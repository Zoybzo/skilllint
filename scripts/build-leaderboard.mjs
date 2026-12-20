#!/usr/bin/env node
/**
 * Build the static skilllint leaderboard in docs/.
 *
 * For every repository listed in scripts/leaderboard-repos.json, fetch its
 * SKILL.md / AGENTS.md files into a temporary directory (never inside the
 * repo), scan them with skilllint, and write docs/data.json plus a
 * self-contained docs/index.html (inline CSS and JS, no external assets).
 *
 * When a GitHub token is available (GITHUB_TOKEN, GH_TOKEN, or `gh auth token`)
 * the files are downloaded through the GitHub API, which avoids cloning large
 * repositories. Without a token the script falls back to `git clone --depth 1`.
 *
 * Usage: npm run leaderboard
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { VERSION } from '../src/version.js';
import { DEFAULT_EXCLUDES, discoverFiles } from '../src/scanner.js';
import { scanFile } from '../src/engine.js';
import { isMcpConfigPath } from '../src/mcp.js';
import { averageScore, countBySeverity, gradeFor } from '../src/scoring.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const REPOS_FILE = path.join(__dirname, 'leaderboard-repos.json');
const DOCS_DIR = path.join(ROOT, 'docs');
const CLONE_TIMEOUT_MS = 180_000;
const API_TIMEOUT_MS = 30_000;
const API_CONCURRENCY = 8;
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SKILL_TARGET_NAMES = new Set(['SKILL.md', 'AGENTS.md']);
const MCP_TARGET_NAMES = new Set(['.mcp.json', 'mcp.json', 'mcp_config.json', 'claude_desktop_config.json']);
const TARGET_NAMES = new Set([...SKILL_TARGET_NAMES, ...MCP_TARGET_NAMES]);
const SEVERITY_ORDER = ['critical', 'high', 'medium', 'low', 'info'];

export function normalizeRepoEntries(raw) {
  if (!Array.isArray(raw)) throw new Error('leaderboard-repos.json must contain an array');
  const entries = [];
  for (const item of raw) {
    const repo = typeof item === 'string' ? item : item && item.repo;
    if (typeof repo !== 'string' || !REPO_PATTERN.test(repo) || repo.split('/').includes('..')) {
      throw new Error(`Invalid repository entry: ${JSON.stringify(item)}`);
    }
    entries.push({ repo, url: `https://github.com/${repo}` });
  }
  return entries;
}

function sanitizeReason(error, tempRoot) {
  let text =
    error && error.stderr && String(error.stderr).trim()
      ? String(error.stderr).trim()
      : error && error.message
        ? String(error.message)
        : String(error);
  if (tempRoot) text = text.split(tempRoot).join('<tmp>');
  text = text.replace(/\s+/g, ' ').trim();
  return text.length > 240 ? `${text.slice(0, 237)}...` : text;
}

function resolveToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  try {
    const token = execFileSync('gh', ['auth', 'token'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5_000,
    }).trim();
    return token || null;
  } catch {
    return null;
  }
}

async function githubJson(url, token) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'skilllint',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(API_TIMEOUT_MS) });
  if (!response.ok) {
    let detail = '';
    try {
      const body = await response.json();
      if (body && typeof body.message === 'string') detail = body.message;
    } catch {
      // ignore non-JSON error bodies
    }
    const hint =
      response.status === 403
        ? ' (rate limit or forbidden; set GITHUB_TOKEN or authenticate gh)'
        : '';
    throw new Error(`GitHub API ${response.status}${hint}${detail ? `: ${detail}` : ''}`);
  }
  return response.json();
}

function safeRelative(repoPath) {
  if (typeof repoPath !== 'string' || repoPath.length === 0 || repoPath.startsWith('/')) return null;
  const segments = repoPath.split('/');
  if (segments.some((seg) => seg === '' || seg === '.' || seg === '..' || seg === '.git')) return null;
  return segments.join('/');
}

function hasExcludedSegment(rel) {
  return rel.split('/').some((segment) => DEFAULT_EXCLUDES.includes(segment));
}

async function mapLimit(items, limit, iteratee) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await iteratee(items[index], index);
    }
  }
  const workers = [];
  for (let i = 0; i < Math.min(limit, items.length); i += 1) workers.push(worker());
  await Promise.all(workers);
  return results;
}

async function downloadViaApi(entry, token, tempRoot) {
  const dir = path.join(tempRoot, entry.repo.replace('/', '__'));
  const tree = await githubJson(
    `https://api.github.com/repos/${entry.repo}/git/trees/HEAD?recursive=1`,
    token,
  );
  if (!tree || !Array.isArray(tree.tree)) throw new Error('GitHub API returned no tree');
  const blobs = [];
  for (const item of tree.tree) {
    if (!item || item.type !== 'blob' || typeof item.path !== 'string') continue;
    const rel = safeRelative(item.path);
    if (!rel || hasExcludedSegment(rel)) continue;
    blobs.push({ rel, sha: item.sha, target: TARGET_NAMES.has(path.posix.basename(rel)) });
  }
  const targets = blobs.filter((blob) => blob.target);
  if (targets.length === 0) {
    return { dir, empty: true };
  }

  // Materialize empty placeholders for other files so local path references
  // (Q-011) resolve the same way they would in a full checkout.
  for (const blob of blobs) {
    if (blob.target) continue;
    const full = path.join(dir, blob.rel);
    if (!full.startsWith(dir + path.sep)) continue;
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, '');
  }

  await mapLimit(targets, API_CONCURRENCY, async (blob) => {
    const data = await githubJson(
      `https://api.github.com/repos/${entry.repo}/git/blobs/${blob.sha}`,
      token,
    );
    const content =
      data && data.encoding === 'base64'
        ? Buffer.from(data.content || '', 'base64').toString('utf8')
        : String((data && data.content) || '');
    const full = path.join(dir, blob.rel);
    if (!full.startsWith(dir + path.sep)) return;
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  });
  return { dir };
}

function cloneRepo(entry, tempRoot) {
  const dir = path.join(tempRoot, entry.repo.replace('/', '__'));
  execFileSync(
    'git',
    ['clone', '--depth', '1', '--single-branch', '--no-tags', '--quiet', entry.url, dir],
    {
      stdio: ['ignore', 'ignore', 'pipe'],
      timeout: CLONE_TIMEOUT_MS,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_LFS_SKIP_SMUDGE: '1' },
    },
  );
  return dir;
}

function scanRepo(entry, dir) {
  const files = discoverFiles([dir], { cwd: dir });
  if (files.length === 0) {
    return { skipped: 'no SKILL.md, AGENTS.md, or MCP config files found' };
  }
  const results = files.map((file) => scanFile(file.absPath, { displayPath: file.displayPath }));
  const mcpFiles = files.filter((file) => isMcpConfigPath(file.displayPath)).length;
  const skillFiles = results.length - mcpFiles;
  const findings = results.flatMap((result) => result.findings);
  const score = averageScore(results.map((result) => result.score));
  const categories = {
    'prompt-injection': 0,
    privilege: 0,
    'external-script': 0,
    destructive: 0,
    quality: 0,
    mcp: 0,
  };
  const ruleCounts = new Map();
  for (const finding of findings) {
    if (finding.category in categories) categories[finding.category] += 1;
    const current = ruleCounts.get(finding.ruleId) || { ruleId: finding.ruleId, severity: finding.severity, count: 0 };
    current.count += 1;
    ruleCounts.set(finding.ruleId, current);
  }
  const topRules = [...ruleCounts.values()]
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      const sev = SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity);
      if (sev !== 0) return sev;
      return a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : 0;
    })
    .slice(0, 5);
  return {
    repo: entry.repo,
    url: entry.url,
    score,
    grade: gradeFor(score),
    counts: countBySeverity(findings),
    skillFiles,
    mcpFiles,
    totalFiles: results.length,
    totalFindings: findings.length,
    categories,
    topRules,
  };
}

export async function buildLeaderboardData(entries, options = {}) {
  const log = options.log || (() => {});
  const token = options.token !== undefined ? options.token : resolveToken();
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skilllint-leaderboard-'));
  const repos = [];
  const skipped = [];
  try {
    for (const entry of entries) {
      log(`scanning ${entry.repo} (${token ? 'GitHub API' : 'git clone'}) ...`);
      try {
        let dir;
        if (token) {
          const downloaded = await downloadViaApi(entry, token, tempRoot);
          dir = downloaded.dir;
          if (downloaded.empty) {
            skipped.push({ repo: entry.repo, reason: 'no SKILL.md, AGENTS.md, or MCP config files found' });
            log('  skipped: no SKILL.md or AGENTS.md files found');
            continue;
          }
        } else {
          dir = cloneRepo(entry, tempRoot);
        }
        const scanned = scanRepo(entry, dir);
        if (scanned.skipped) {
          skipped.push({ repo: entry.repo, reason: scanned.skipped });
          log(`  skipped: ${scanned.skipped}`);
        } else {
          repos.push(scanned);
          log(`  ${scanned.skillFiles} file(s), score ${scanned.score}, grade ${scanned.grade}`);
        }
      } catch (error) {
        const reason = sanitizeReason(error, tempRoot);
        skipped.push({ repo: entry.repo, reason });
        log(`  skipped: ${reason}`);
      } finally {
        // Remove each checkout as soon as it has been scanned to keep disk usage low.
        const dir = path.join(tempRoot, entry.repo.replace('/', '__'));
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }

  repos.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.repo < b.repo) return -1;
    if (a.repo > b.repo) return 1;
    return 0;
  });
  skipped.sort((a, b) => (a.repo < b.repo ? -1 : a.repo > b.repo ? 1 : 0));

  const generatedAt = options.generatedAt || new Date().toISOString().slice(0, 10);
  return {
    tool: 'skilllint',
    version: VERSION,
    generatedAt,
    repos,
    skipped,
  };
}

function formatTopRules(topRules) {
  if (!Array.isArray(topRules) || topRules.length === 0) return '';
  return topRules
    .slice(0, 4)
    .map((rule) => `${rule.ruleId} (${rule.count})`)
    .join(', ');
}

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderHtml(data) {
  const generated = escapeHtml(data.generatedAt);
  const rows = data.repos
    .map((entry, index) => {
      const counts = entry.counts;
      return `        <tr data-search="${escapeHtml(entry.repo.toLowerCase())}" data-score="${entry.score}" data-grade="${escapeHtml(entry.grade)}" data-high="${counts.high}" data-files="${entry.totalFiles ?? entry.skillFiles}" data-mcp="${entry.mcpFiles ?? 0}">
          <td class="rank">${index + 1}</td>
          <td class="repo"><a href="${escapeHtml(entry.url)}" rel="noopener noreferrer">${escapeHtml(entry.repo)}</a></td>
          <td class="num score">${entry.score}</td>
          <td><span class="grade grade-${escapeHtml(entry.grade)}">${escapeHtml(entry.grade)}</span></td>
          <td class="num high">${counts.high}</td>
          <td class="num">${counts.critical}</td>
          <td class="num">${counts.medium}</td>
          <td class="num">${counts.low}</td>
          <td class="num">${counts.info}</td>
          <td class="num">${entry.skillFiles}</td>
          <td class="num">${entry.mcpFiles ?? 0}</td>
          <td class="rules">${escapeHtml(formatTopRules(entry.topRules))}</td>
        </tr>`;
    })
    .join('\n');

  const skippedHtml =
    data.skipped.length > 0
      ? `\n      <section class="skipped">
        <h2>Skipped repositories</h2>
        <ul>
${data.skipped
  .map(
    (item) =>
      `          <li><code>${escapeHtml(item.repo)}</code>: ${escapeHtml(item.reason)}</li>`,
  )
  .join('\n')}
        </ul>
      </section>`
      : '';

  const jsonForScript = JSON.stringify(data).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>skilllint Leaderboard</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f6f7f9;
      --panel: #ffffff;
      --text: #1c2430;
      --muted: #5b6675;
      --border: #d9dee5;
      --accent: #0b63ce;
      --good: #157347;
      --warn: #9a6700;
      --bad: #b42318;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #12161c;
        --panel: #1a2029;
        --text: #e8edf3;
        --muted: #9aa7b5;
        --border: #2d3744;
        --accent: #6aa9ff;
        --good: #4cc38a;
        --warn: #e3b341;
        --bad: #ff7b72;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 2rem 1rem 3rem;
      background: var(--bg);
      color: var(--text);
      font: 15px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    }
    main { max-width: 1080px; margin: 0 auto; }
    header h1 { margin: 0 0 0.25rem; font-size: 1.9rem; letter-spacing: -0.02em; }
    header p { margin: 0.25rem 0; color: var(--muted); }
    .meta { font-size: 0.9rem; }
    .card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 1rem;
      margin-top: 1.25rem;
    }
    .controls { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; justify-content: space-between; margin-bottom: 0.75rem; }
    .controls input {
      width: min(340px, 100%);
      padding: 0.5rem 0.65rem;
      border: 1px solid var(--border);
      border-radius: 6px;
      background: var(--bg);
      color: var(--text);
      font: inherit;
    }
    .controls .hint { color: var(--muted); font-size: 0.85rem; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    th, td { padding: 0.55rem 0.65rem; border-bottom: 1px solid var(--border); text-align: left; white-space: nowrap; }
    th { font-size: 0.82rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); user-select: none; }
    th.sortable { cursor: pointer; }
    th.sortable:hover, th.sortable:focus-visible { color: var(--text); }
    th[aria-sort="ascending"]::after { content: " \\25B2"; font-size: 0.7em; }
    th[aria-sort="descending"]::after { content: " \\25BC"; font-size: 0.7em; }
    td.num, th.num { text-align: right; }
    td.rank { color: var(--muted); }
    td.repo a { color: var(--accent); text-decoration: none; font-weight: 600; }
    td.repo a:hover { text-decoration: underline; }
    td.score { font-weight: 700; }
    td.high { font-weight: 600; }
    .grade { display: inline-block; min-width: 1.7em; text-align: center; padding: 0.05rem 0.35rem; border-radius: 999px; font-weight: 700; font-size: 0.85em; border: 1px solid currentColor; }
    .grade-A, .grade-B { color: var(--good); }
    .grade-C { color: var(--warn); }
    .grade-D, .grade-F { color: var(--bad); }
    .empty { padding: 1rem 0.25rem; color: var(--muted); }
    .skipped { margin-top: 1.25rem; font-size: 0.9rem; color: var(--muted); }
    .skipped h2 { font-size: 1rem; color: var(--text); margin: 0 0 0.4rem; }
    .skipped ul { margin: 0; padding-left: 1.2rem; }
    footer { margin-top: 1.5rem; color: var(--muted); font-size: 0.85rem; }
    footer a { color: var(--accent); }
    .badge { display: inline-block; padding: 0.1rem 0.5rem; border: 1px solid var(--border); border-radius: 999px; font-size: 0.8rem; margin-left: 0.35rem; }
  </style>
</head>
<body>
  <main>
    <header>
      <h1>skilllint Leaderboard</h1>
      <p>Real public repositories of Agent Skills, scored by <a href="https://github.com/Zoybzo/skilllint">skilllint</a>.</p>
      <p class="meta">Generated <time datetime="${generated}">${generated}</time> &middot; 由 skilllint 自动生成 &middot; Generated automatically by skilllint v${escapeHtml(data.version)} <span class="badge">${data.repos.length} scanned &middot; ${data.skipped.length} skipped</span></p>
      <p class="meta">Each repository's skill and MCP files are fetched into a temporary directory (via the GitHub API or a shallow clone) and every SKILL.md, AGENTS.md, and supported MCP config is scanned. The score is the rounded average of the per-file scores (0&ndash;100); click a column heading to sort and type to filter.</p>
    </header>

    <section class="card" aria-label="Leaderboard">
      <div class="controls">
        <input id="search" type="search" placeholder="Filter repositories..." aria-label="Filter repositories">
        <span class="hint" id="visible-count"></span>
      </div>
      <div class="table-wrap">
      <table id="leaderboard">
        <thead>
          <tr>
            <th class="num">#</th>
            <th class="sortable" data-sort="repo" aria-sort="none">Repository</th>
            <th class="sortable num" data-sort="score" aria-sort="none">Score</th>
            <th class="sortable" data-sort="grade" aria-sort="none">Grade</th>
            <th class="sortable num" data-sort="high" aria-sort="none">High</th>
            <th class="sortable num" data-sort="critical" aria-sort="none">Critical</th>
            <th class="sortable num" data-sort="medium" aria-sort="none">Medium</th>
            <th class="sortable num" data-sort="low" aria-sort="none">Low</th>
            <th class="sortable num" data-sort="info" aria-sort="none">Info</th>
            <th class="sortable num" data-sort="files" aria-sort="none">Skill files</th>
            <th class="sortable num" data-sort="mcp" aria-sort="none">MCP files</th>
            <th>Top rules</th>
          </tr>
        </thead>
        <tbody>
${rows}
        </tbody>
      </table>
      <p id="empty" class="empty" hidden>No repositories match this filter.</p>
      </div>
    </section>${skippedHtml}

    <footer>
      <p>Static snapshot generated by <code>npm run leaderboard</code> from <code>scripts/leaderboard-repos.json</code>. Scores reflect the repository state on the generated date and will change as repositories evolve. &mdash; <a href="https://github.com/Zoybzo/skilllint">skilllint on GitHub</a></p>
      <p>由 <a href="https://github.com/Zoybzo/skilllint">skilllint</a> 自动生成 / Generated automatically by skilllint.</p>
    </footer>
  </main>
  <script type="application/json" id="leaderboard-data">${jsonForScript}</script>
  <script>
    (function () {
      var table = document.getElementById('leaderboard');
      var tbody = table.querySelector('tbody');
      var search = document.getElementById('search');
      var empty = document.getElementById('empty');
      var visibleCount = document.getElementById('visible-count');
      var rows = Array.prototype.slice.call(tbody.querySelectorAll('tr'));
      var headers = Array.prototype.slice.call(table.querySelectorAll('th.sortable'));
      var sortKey = null;
      var sortDirection = 1;

      function valueOf(row, key) {
        if (key === 'repo') return row.getAttribute('data-search') || '';
        if (key === 'grade') return row.getAttribute('data-grade') || '';
        return Number(row.getAttribute('data-' + key) || 0);
      }

      function sortRows() {
        rows.sort(function (a, b) {
          var av = valueOf(a, sortKey);
          var bv = valueOf(b, sortKey);
          if (av < bv) return -1 * sortDirection;
          if (av > bv) return 1 * sortDirection;
          return (a.getAttribute('data-search') || '').localeCompare(b.getAttribute('data-search') || '');
        });
        rows.forEach(function (row) { tbody.appendChild(row); });
      }

      function applyFilter() {
        var query = search.value.trim().toLowerCase();
        var shown = 0;
        rows.forEach(function (row) {
          var match = !query || (row.getAttribute('data-search') || '').indexOf(query) !== -1;
          row.hidden = !match;
          if (match) {
            shown += 1;
            row.querySelector('.rank').textContent = String(shown);
          }
        });
        empty.hidden = shown !== 0;
        visibleCount.textContent = shown + ' of ' + rows.length + ' repositories';
      }

      headers.forEach(function (th) {
        function activate() {
          var key = th.getAttribute('data-sort');
          if (sortKey === key) {
            sortDirection = -sortDirection;
          } else {
            sortKey = key;
            sortDirection = key === 'repo' || key === 'grade' ? 1 : -1;
          }
          headers.forEach(function (other) { other.setAttribute('aria-sort', 'none'); });
          th.setAttribute('aria-sort', sortDirection === 1 ? 'ascending' : 'descending');
          sortRows();
          applyFilter();
        }
        th.addEventListener('click', activate);
        th.addEventListener('keydown', function (event) {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(); }
        });
        th.setAttribute('tabindex', '0');
        th.setAttribute('role', 'button');
      });

      search.addEventListener('input', applyFilter);
      applyFilter();
    })();
  </script>
</body>
</html>
`;
}

export function writeLeaderboardOutputs(data, docsDir = DOCS_DIR) {
  fs.mkdirSync(docsDir, { recursive: true });
  const dataPath = path.join(docsDir, 'data.json');
  const htmlPath = path.join(docsDir, 'index.html');
  fs.writeFileSync(dataPath, `${JSON.stringify(data, null, 2)}\n`);
  fs.writeFileSync(htmlPath, renderHtml(data));
  return { dataPath, htmlPath };
}

export async function main(argv = process.argv.slice(2)) {
  const raw = JSON.parse(fs.readFileSync(REPOS_FILE, 'utf8'));
  const entries = normalizeRepoEntries(raw);
  const data = await buildLeaderboardData(entries, {
    generatedAt: process.env.SKILLLINT_LEADERBOARD_DATE || undefined,
    log: (line) => process.stdout.write(`${line}\n`),
  });
  const { dataPath, htmlPath } = writeLeaderboardOutputs(data);
  process.stdout.write(
    `Wrote ${path.relative(ROOT, dataPath)} and ${path.relative(ROOT, htmlPath)} (${data.repos.length} repositories, ${data.skipped.length} skipped)\n`,
  );
  return data;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    process.stderr.write(`skilllint leaderboard: ${error && error.message ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}

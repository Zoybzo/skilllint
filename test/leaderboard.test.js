import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildLeaderboardData,
  escapeHtml,
  normalizeRepoEntries,
  renderHtml,
  writeLeaderboardOutputs,
} from '../scripts/build-leaderboard.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPOS_FILE = path.join(ROOT, 'scripts', 'leaderboard-repos.json');

const sampleData = {
  tool: 'skilllint',
  version: '0.1.0',
  generatedAt: '2026-01-02',
  repos: [
    {
      repo: 'owner/good-skill',
      url: 'https://github.com/owner/good-skill',
      score: 100,
      grade: 'A',
      counts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
      skillFiles: 3,
      totalFindings: 0,
    },
    {
      repo: 'owner/risky-skill',
      url: 'https://github.com/owner/risky-skill',
      score: 40,
      grade: 'D',
      counts: { critical: 1, high: 1, medium: 0, low: 0, info: 2 },
      skillFiles: 1,
      totalFindings: 4,
    },
  ],
  skipped: [{ repo: 'owner/missing', reason: 'no SKILL.md or AGENTS.md files found' }],
};

test('normalizeRepoEntries accepts strings and objects and builds URLs', () => {
  const entries = normalizeRepoEntries(['owner/one', { repo: 'owner/two' }]);
  assert.deepEqual(entries, [
    { repo: 'owner/one', url: 'https://github.com/owner/one' },
    { repo: 'owner/two', url: 'https://github.com/owner/two' },
  ]);
});

test('normalizeRepoEntries rejects malformed input', () => {
  assert.throws(() => normalizeRepoEntries('owner/one'), /array/);
  assert.throws(() => normalizeRepoEntries([123]), /Invalid repository/);
  assert.throws(() => normalizeRepoEntries(['not-a-repo']), /Invalid repository/);
  assert.throws(() => normalizeRepoEntries(['owner/../other']), /Invalid repository/);
  assert.throws(() => normalizeRepoEntries(['owner/repo/extra']), /Invalid repository/);
});

test('leaderboard-repos.json contains at least five valid repositories', () => {
  const raw = JSON.parse(fs.readFileSync(REPOS_FILE, 'utf8'));
  const entries = normalizeRepoEntries(raw);
  assert.ok(entries.length >= 5, `expected >= 5 repos, got ${entries.length}`);
  assert.equal(new Set(entries.map((entry) => entry.repo)).size, entries.length);
});

test('escapeHtml escapes HTML metacharacters', () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

test('renderHtml produces a self-contained leaderboard page', () => {
  const html = renderHtml(sampleData);
  assert.match(html, /<title>skilllint Leaderboard<\/title>/);
  assert.match(html, /Generated <time datetime="2026-01-02">2026-01-02<\/time>/);
  assert.match(html, /由 skilllint 自动生成/);
  assert.match(html, /owner\/good-skill/);
  assert.match(html, /href="https:\/\/github\.com\/owner\/good-skill"/);
  assert.match(html, /data-sort="score"/);
  assert.match(html, /id="search"/);
  assert.match(html, /Skipped repositories/);
  assert.match(html, /owner\/missing/);
  assert.match(html, /2 scanned &middot; 1 skipped/);
  // Inline assets only: no external stylesheet or script tags.
  assert.doesNotMatch(html, /<link\b/i);
  assert.doesNotMatch(html, /<script[^>]+\bsrc=/i);
  assert.doesNotMatch(html, /<img\b/i);
});

test('renderHtml escapes repository data and skipped reasons', () => {
  const data = {
    ...sampleData,
    repos: [
      {
        ...sampleData.repos[0],
        repo: 'evil/<repo>',
        url: 'https://github.com/evil/</script><script>alert(1)</script>',
        grade: 'A',
      },
    ],
    skipped: [{ repo: 'x/y', reason: '<img src=x onerror=alert(1)>' }],
  };
  const html = renderHtml(data);
  assert.ok(!html.includes('<img src=x onerror=alert(1)>'));
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.ok(!html.includes('evil/<repo>'));
  assert.match(html, /evil\/&lt;repo&gt;/);
  // JSON embedded in a script tag must not allow a closing script tag.
  assert.ok(!html.includes('</script><script>alert(1)</script>'));
});

test('buildLeaderboardData handles an empty repository list deterministically', async () => {
  const options = { token: null, generatedAt: '2026-01-02' };
  const first = await buildLeaderboardData([], options);
  const second = await buildLeaderboardData([], options);
  assert.deepEqual(first, second);
  assert.deepEqual(first, {
    tool: 'skilllint',
    version: '0.1.0',
    generatedAt: '2026-01-02',
    repos: [],
    skipped: [],
  });
});

test('writeLeaderboardOutputs writes deterministic data.json and index.html', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skilllint-leaderboard-test-'));
  try {
    const first = writeLeaderboardOutputs(sampleData, dir);
    const dataBefore = fs.readFileSync(first.dataPath, 'utf8');
    const htmlBefore = fs.readFileSync(first.htmlPath, 'utf8');
    const second = writeLeaderboardOutputs(sampleData, dir);
    const dataAfter = fs.readFileSync(second.dataPath, 'utf8');
    const htmlAfter = fs.readFileSync(second.htmlPath, 'utf8');

    assert.equal(dataBefore, dataAfter);
    assert.equal(htmlBefore, htmlAfter);
    assert.deepEqual(JSON.parse(dataAfter), sampleData);
    assert.equal(htmlAfter, renderHtml(sampleData));
    assert.ok(dataAfter.endsWith('\n'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

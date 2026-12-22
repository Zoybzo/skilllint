import fs from 'node:fs';
import path from 'node:path';
import { parseFrontmatter } from './frontmatter.js';
import { parseIgnoreDirectives } from './ignore.js';
import { isMcpConfigPath, parseMcpConfig } from './mcp.js';
import { rules, validateRules } from './rules/index.js';
import { compareSeverity, scoreFindings } from './scoring.js';
import { truncate } from './rules/helpers.js';

export const SNIPPET_MAX = 120;

const INVISIBLE_RE = /[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/g;

const registryErrors = validateRules();
if (registryErrors.length > 0) {
  throw new Error(`Invalid rule registry: ${registryErrors.join('; ')}`);
}

export function toPosixPath(value) {
  return value.split(path.sep).join('/');
}

export const SCRIPT_EXTENSIONS = new Set([
  '.ps1',
  '.psm1',
  '.sh',
  '.bash',
  '.zsh',
  '.bat',
  '.cmd',
  '.js',
  '.mjs',
  '.cjs',
  '.py',
  '.vbs',
  '.hta',
]);

export function isScriptPath(filePath) {
  return SCRIPT_EXTENSIONS.has(path.extname(String(filePath)).toLowerCase());
}

export function detectKind(filePath) {
  if (isMcpConfigPath(filePath)) return 'mcp';
  const base = path.basename(filePath);
  if (base === 'SKILL.md') return 'skill';
  if (base === 'AGENTS.md') return 'agents';
  if (isScriptPath(filePath)) return 'script';
  return 'other';
}

export function escapeInvisible(text) {
  return String(text ?? '').replace(INVISIBLE_RE, (ch) => {
    const code = ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
    return `<U+${code}>`;
  });
}

export function makeSnippet(lineText) {
  const escaped = escapeInvisible(lineText ?? '');
  return truncate(escaped, SNIPPET_MAX);
}

function normalizeIgnoreSet(ignoreRules) {
  const set = new Set();
  if (!ignoreRules) return set;
  const values = ignoreRules instanceof Set ? [...ignoreRules] : Array.isArray(ignoreRules) ? ignoreRules : [ignoreRules];
  for (const value of values) {
    if (typeof value !== 'string') continue;
    for (const part of value.split(',')) {
      const id = part.trim().toUpperCase();
      if (id) set.add(id);
    }
  }
  return set;
}

function clampLine(line, lineCount) {
  const number = Number.isFinite(line) ? Math.trunc(line) : 1;
  if (number < 1) return 1;
  if (lineCount > 0 && number > lineCount) return lineCount;
  return number;
}

/**
 * Lint file content in memory. Pure apart from the optional local-path
 * existence check performed by Q-011 (which needs options.filePath).
 */
export function lintContent(rawContent, options = {}) {
  let content = String(rawContent ?? '');
  if (content.charCodeAt(0) === 0xfeff) content = content.slice(1);

  const filePath = options.filePath || '';
  const kind = options.kind || detectKind(filePath);
  const lines = content.split(/\r?\n/);
  const frontmatter = parseFrontmatter(content);
  const dirName = options.dirName ?? (filePath ? path.basename(path.dirname(filePath)) : undefined);
  const doc = {
    content,
    lines,
    filePath,
    kind,
    dirName,
    frontmatter,
    body: frontmatter.body,
    bodyStartLine: frontmatter.bodyStartLine,
    mcp: kind === 'mcp' ? parseMcpConfig(content) : null,
  };

  const ignoreState = parseIgnoreDirectives(content, {
    json: kind === 'mcp',
    lineComments: kind === 'script',
  });
  const ignoreRules = normalizeIgnoreSet(options.ignoreRules);
  const findings = [];
  const seen = new Set();

  for (const rule of rules) {
    if (ignoreRules.has(rule.id)) continue;
    // script files only run rules explicitly enabled for static script IOC
    // checks. MCP configuration files only run MCP rules, and MCP rules only
    // run on MCP configuration files. Other kinds keep the legacy rules.
    if (kind === 'script') {
      if (!rule.scriptScan) continue;
    } else if (kind === 'mcp' ? rule.category !== 'mcp' : rule.category === 'mcp') {
      continue;
    }
    const rawFindings = rule.check(doc) || [];
    for (const raw of rawFindings) {
      if (!raw) continue;
      const line = clampLine(raw.line, lines.length);
      const severity = raw.severity || rule.severity;
      const message = raw.message || rule.message;
      const ruleId = raw.ruleId || rule.id;
      if (ruleId !== rule.id) continue; // checks only emit for their own rule
      if (ignoreState.isSuppressed(line, ruleId)) continue;
      if (ignoreRules.has(ruleId)) continue;
      const uniqueKey = `${ruleId}|${line}|${message}`;
      if (seen.has(uniqueKey)) continue;
      seen.add(uniqueKey);
      const snippet = typeof raw.snippet === 'string'
        ? makeSnippet(raw.snippet)
        : makeSnippet(lines[line - 1] ?? '');
      findings.push({
        ruleId,
        title: rule.title,
        category: rule.category,
        severity,
        line,
        snippet,
        message,
        advice: rule.advice,
      });
    }
  }

  findings.sort((a, b) => {
    if (a.line !== b.line) return a.line - b.line;
    const bySeverity = compareSeverity(a.severity, b.severity);
    if (bySeverity !== 0) return bySeverity;
    if (a.ruleId !== b.ruleId) return a.ruleId < b.ruleId ? -1 : 1;
    if (a.message !== b.message) return a.message < b.message ? -1 : 1;
    return 0;
  });

  const { score, grade } = scoreFindings(findings);
  return { score, grade, findings };
}

export function scanFile(filePath, options = {}) {
  const content = fs.readFileSync(filePath, 'utf8');
  const displayPath = options.displayPath
    ? toPosixPath(options.displayPath)
    : toPosixPath(filePath);
  const { score, grade, findings } = lintContent(content, {
    ...options,
    filePath,
    displayPath,
  });
  return { path: displayPath, score, grade, findings };
}

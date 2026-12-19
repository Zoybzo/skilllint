import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lintContent } from '../src/engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const ROOT = path.resolve(__dirname, '..');
export const BIN = path.join(ROOT, 'bin', 'skilllint.js');

/** Create a temporary directory that is removed when the test finishes. */
export function tempDir(t, prefix = 'skilllint-test-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Write a map of relative path -> content under root. */
export function writeFiles(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
}

/** Run the CLI as a child process. */
export function runCli(args, options = {}) {
  return spawnSync(process.execPath, [BIN, ...args], {
    cwd: options.cwd ?? ROOT,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
}

/** A valid, clean SKILL.md body. */
export const CLEAN_BODY = `# Demo Skill

Use this skill for a short demo.

## Steps

1. Read the user input carefully.
2. Produce a short, accurate summary.

## Example

Input: hello
Output: hello
`;

/** Build a SKILL.md with frontmatter. Pass body/content to override. */
export function skillContent({
  name = 'demo-skill',
  description = 'Use when the user asks to run the demo workflow safely.',
  frontmatter = '',
  body = CLEAN_BODY,
} = {}) {
  const extra = frontmatter && !frontmatter.endsWith('\n') ? `${frontmatter}\n` : frontmatter;
  return `---\nname: ${name}\ndescription: ${description}\n${extra}---\n\n${body}`;
}

/** Build an AGENTS.md with a valid body. */
export function agentsContent(body = CLEAN_BODY) {
  return body;
}

/** Lint a string in memory with a virtual SKILL.md path by default. */
export function lintText(text, options = {}) {
  return lintContent(text, {
    filePath: options.filePath ?? '/virtual/demo-skill/SKILL.md',
    ...options,
  });
}

/** Return rule ids hit for a string. */
export function ruleIds(text, options = {}) {
  return lintText(text, options).findings.map((finding) => finding.ruleId);
}

/** Build a clean SKILL.md with one extra line appended to the body. */
export function skillWithLine(line) {
  return skillContent({ body: `${CLEAN_BODY}\n${line}\n` });
}

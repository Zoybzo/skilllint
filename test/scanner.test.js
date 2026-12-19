import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_EXCLUDES,
  TARGET_FILENAMES,
  SkilllintIOError,
  discoverFiles,
} from '../src/scanner.js';
import { ROOT, agentsContent, skillContent, tempDir, writeFiles } from './helpers.js';

function sampleTree(root) {
  writeFiles(root, {
    'a-skill/SKILL.md': skillContent(),
    'b-skill/SKILL.md': skillContent(),
    'nested/deep/SKILL.md': skillContent(),
    'agents/AGENTS.md': agentsContent(),
    'skill.md': skillContent(),
    'Agents.md': agentsContent(),
    'README.md': '# readme\n',
    'docs/notes.txt': 'notes\n',
  });
  return root;
}

test('discoverFiles finds SKILL.md and AGENTS.md recursively with exact case', (t) => {
  const root = tempDir(t);
  sampleTree(root);
  const files = discoverFiles([root], { cwd: root });
  assert.deepEqual(
    files.map((f) => f.displayPath),
    [
      'a-skill/SKILL.md',
      'agents/AGENTS.md',
      'b-skill/SKILL.md',
      'nested/deep/SKILL.md',
    ],
  );
  assert.equal(TARGET_FILENAMES.has('SKILL.md'), true);
  assert.equal(TARGET_FILENAMES.has('AGENTS.md'), true);
  assert.equal(files.every((f) => path.isAbsolute(f.absPath)), true);
  assert.equal(files.every((f) => f.explicit === false), true);
});

test('discoverFiles excludes node_modules, .git, dist and coverage by default', (t) => {
  const root = tempDir(t);
  writeFiles(root, {
    'ok/SKILL.md': skillContent(),
    'node_modules/pkg/SKILL.md': skillContent(),
    '.git/hooks/SKILL.md': skillContent(),
    'dist/SKILL.md': skillContent(),
    'coverage/AGENTS.md': agentsContent(),
    'src/dist/SKILL.md': skillContent(),
    'deep/node_modules/x/SKILL.md': skillContent(),
  });
  assert.deepEqual(DEFAULT_EXCLUDES, ['node_modules', '.git', 'dist', 'coverage']);
  const files = discoverFiles([root], { cwd: root });
  assert.deepEqual(
    files.map((f) => f.displayPath),
    ['ok/SKILL.md'],
  );
});

test('discoverFiles supports glob and path exclusion patterns', (t) => {
  const root = tempDir(t);
  writeFiles(root, {
    'skills/keep/SKILL.md': skillContent(),
    'skills/vendor/SKILL.md': skillContent(),
    'skills/generated/a/SKILL.md': skillContent(),
    'skills/tmp-one.tmp/SKILL.md': skillContent(),
    'skills/other/AGENTS.md': agentsContent(),
  });
  const byName = discoverFiles([root], { cwd: root, excludes: ['vendor'] });
  assert.deepEqual(
    byName.map((f) => f.displayPath),
    [
      'skills/generated/a/SKILL.md',
      'skills/keep/SKILL.md',
      'skills/other/AGENTS.md',
      'skills/tmp-one.tmp/SKILL.md',
    ],
  );

  const byPath = discoverFiles([root], { cwd: root, excludes: ['skills/generated', '*.tmp'] });
  assert.deepEqual(
    byPath.map((f) => f.displayPath),
    ['skills/keep/SKILL.md', 'skills/other/AGENTS.md', 'skills/vendor/SKILL.md'],
  );

  const commaSeparated = discoverFiles([root], { cwd: root, excludes: ['vendor, skills/generated'] });
  assert.deepEqual(
    commaSeparated.map((f) => f.displayPath),
    ['skills/keep/SKILL.md', 'skills/other/AGENTS.md', 'skills/tmp-one.tmp/SKILL.md'],
  );
});

test('explicit files are scanned even without a standard name or under excluded dirs', (t) => {
  const root = tempDir(t);
  writeFiles(root, {
    'notes/checklist.md': '# checklist\n',
    'skills/vendor/SKILL.md': skillContent(),
  });
  const files = discoverFiles(
    ['notes/checklist.md', 'skills/vendor/SKILL.md'],
    { cwd: root, excludes: ['vendor'] },
  );
  assert.deepEqual(
    files.map((f) => f.displayPath),
    ['notes/checklist.md', 'skills/vendor/SKILL.md'],
  );
  assert.equal(files.every((f) => f.explicit === true), true);
});

test('relative paths use POSIX separators relative to cwd', (t) => {
  const root = tempDir(t);
  writeFiles(root, { 'one/two/SKILL.md': skillContent() });
  const files = discoverFiles(['.'], { cwd: root });
  assert.equal(files.length, 1);
  assert.equal(files[0].displayPath, 'one/two/SKILL.md');
  assert.equal(files[0].displayPath.includes('\\'), false);
});

test('discoverFiles with no paths scans the current directory', (t) => {
  const root = tempDir(t);
  writeFiles(root, { 'demo/SKILL.md': skillContent() });
  const files = discoverFiles([], { cwd: root });
  assert.deepEqual(files.map((f) => f.displayPath), ['demo/SKILL.md']);
});

test('discoverFiles deduplicates overlapping inputs and orders deterministically', (t) => {
  const root = tempDir(t);
  writeFiles(root, {
    'a/SKILL.md': skillContent(),
    'b/SKILL.md': skillContent(),
  });
  const first = discoverFiles([root, path.join(root, 'b'), path.join(root, 'a', 'SKILL.md')], { cwd: root });
  const second = discoverFiles([path.join(root, 'a', 'SKILL.md'), path.join(root, 'b'), root], { cwd: root });
  assert.deepEqual(first.map((f) => f.displayPath), ['a/SKILL.md', 'b/SKILL.md']);
  assert.deepEqual(second.map((f) => f.displayPath), ['a/SKILL.md', 'b/SKILL.md']);
});

test('symlink cycles and duplicate symlinked files are handled safely', (t) => {
  const root = tempDir(t);
  writeFiles(root, {
    'real/SKILL.md': skillContent(),
    'target.md': skillContent(),
  });
  fs.symlinkSync(root, path.join(root, 'real', 'loop'), 'dir');
  fs.symlinkSync(path.join(root, 'real', 'SKILL.md'), path.join(root, 'alias.md'), 'file');

  const files = discoverFiles([root], { cwd: root });
  const skillFiles = files.filter((f) => path.basename(f.absPath) === 'SKILL.md' || path.basename(f.absPath) === 'alias.md');
  assert.equal(skillFiles.length, 1);
  assert.equal(skillFiles[0].displayPath, 'real/SKILL.md');
  // Non-target files are never picked up, including symlinks to them.
  assert.equal(files.some((f) => f.displayPath.endsWith('target.md')), false);
});

test('missing or unsupported inputs raise SkilllintIOError', (t) => {
  const root = tempDir(t);
  assert.throws(
    () => discoverFiles(['does-not-exist'], { cwd: root }),
    (error) => error instanceof SkilllintIOError && /Path not found/.test(error.message),
  );
});

test('scanning the repository itself finds example targets deterministically', () => {
  const files = discoverFiles([ROOT], { cwd: ROOT });
  assert.ok(files.length >= 5);
  assert.equal(files.some((f) => f.displayPath.startsWith('examples/clean-skills/')), true);
  assert.equal(files.some((f) => f.displayPath.startsWith('examples/risky-skills/')), true);
  assert.equal(files.some((f) => f.displayPath.startsWith('examples/legacy/')), true);
  assert.equal(files.some((f) => f.displayPath.includes('node_modules')), false);
});

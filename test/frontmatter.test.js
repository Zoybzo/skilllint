import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFrontmatter } from '../src/frontmatter.js';

test('parses a simple YAML frontmatter block', () => {
  const content = [
    '---',
    'name: demo-skill',
    'description: Use when the user asks for a demo.',
    '---',
    '# Demo',
    '',
    'Body text.',
  ].join('\n');
  const result = parseFrontmatter(content);
  assert.equal(result.hasFrontmatter, true);
  assert.equal(result.unclosed, false);
  assert.equal(result.data.name, 'demo-skill');
  assert.equal(result.data.description, 'Use when the user asks for a demo.');
  assert.equal(result.bodyStartLine, 5);
  assert.equal(result.fieldLines.name, 2);
  assert.equal(result.fieldLines.description, 3);
  assert.match(result.body, /^# Demo\n\nBody text\.$/);
});

test('content without frontmatter is returned as the body', () => {
  const result = parseFrontmatter('# Just Markdown\n\nHello.');
  assert.equal(result.hasFrontmatter, false);
  assert.equal(result.unclosed, false);
  assert.deepEqual(result.data, {});
  assert.equal(result.bodyStartLine, 1);
  assert.equal(result.body, '# Just Markdown\n\nHello.');
});

test('empty input is handled', () => {
  const result = parseFrontmatter('');
  assert.equal(result.hasFrontmatter, false);
  assert.equal(result.body, '');
  assert.equal(result.bodyStartLine, 1);
});

test('unclosed frontmatter is reported', () => {
  const result = parseFrontmatter('---\nname: demo\ndescription: nope\n');
  assert.equal(result.hasFrontmatter, false);
  assert.equal(result.unclosed, true);
  assert.equal(result.data.name, undefined);
});

test('skips blank separator lines after the closing delimiter', () => {
  const content = ['---', 'name: demo-skill', 'description: Use when the user asks.', '---', '', '# Heading', '', 'Body'].join('\n');
  const result = parseFrontmatter(content);
  assert.equal(result.hasFrontmatter, true);
  assert.equal(result.bodyStartLine, 6);
  assert.equal(result.body, '# Heading\n\nBody');
});

test('content that only starts with --- inside text is not frontmatter', () => {
  const result = parseFrontmatter('# Title\n\n---\nkey: value\n---\n');
  assert.equal(result.hasFrontmatter, false);
  assert.equal(result.body.startsWith('# Title'), true);
});

test('supports folded and literal block scalars', () => {
  const content = [
    '---',
    'name: scalar-skill',
    'description: >',
    '  Use when the user asks for a',
    '  multiline folded description.',
    'notes: |',
    '  line one',
    '  line two',
    '---',
    'Body',
  ].join('\n');
  const { data } = parseFrontmatter(content);
  assert.equal(data.description, 'Use when the user asks for a multiline folded description.');
  assert.equal(data.notes, 'line one\nline two');
});

test('supports quoted strings and strips matching quotes', () => {
  const content = [
    '---',
    'name: "quoted-skill"',
    "description: 'Use when the user asks for a quoted description here.'",
    '---',
    'Body',
  ].join('\n');
  const { data } = parseFrontmatter(content);
  assert.equal(data.name, 'quoted-skill');
  assert.equal(data.description, 'Use when the user asks for a quoted description here.');
});

test('ignores nested mappings while keeping top-level keys', () => {
  const content = [
    '---',
    'name: nested-skill',
    'description: Use when the user asks about nested metadata handling.',
    'metadata:',
    '  type: framework',
    '  author: example',
    'tags:',
    '  - one',
    '  - two',
    '---',
    'Body',
  ].join('\n');
  const { data } = parseFrontmatter(content);
  assert.equal(data.name, 'nested-skill');
  assert.equal(data.description, 'Use when the user asks about nested metadata handling.');
  // Nested values must not leak into top-level keys.
  assert.equal(data.type, undefined);
  assert.equal(data.author, undefined);
  assert.equal(data['- one'], undefined);
});

test('handles CRLF line endings and keeps 1-based body start line', () => {
  const content =
    '---\r\nname: crlf-skill\r\ndescription: Use when the user asks for a CRLF test.\r\n---\r\nBody line\r\n';
  const result = parseFrontmatter(content);
  assert.equal(result.hasFrontmatter, true);
  assert.equal(result.unclosed, false);
  assert.equal(result.data.name, 'crlf-skill');
  assert.equal(result.data.description, 'Use when the user asks for a CRLF test.');
  assert.equal(result.bodyStartLine, 5);
  assert.match(result.body, /^Body line/);
});

test('multiline plain scalar continuation lines are joined', () => {
  const content = [
    '---',
    'name: plain-skill',
    'description: Use when the user asks for a',
    '  continuation line here.',
    '---',
    'Body',
  ].join('\n');
  const { data } = parseFrontmatter(content);
  assert.equal(data.description, 'Use when the user asks for a continuation line here.');
});

test('comments and blank lines in frontmatter are ignored', () => {
  const content = [
    '---',
    '# a comment',
    'name: comment-skill',
    '',
    'description: Use when the user asks about comments in frontmatter.',
    '---',
    'Body',
  ].join('\n');
  const { data } = parseFrontmatter(content);
  assert.equal(data.name, 'comment-skill');
  assert.equal(data.description, 'Use when the user asks about comments in frontmatter.');
});

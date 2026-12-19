import test from 'node:test';
import assert from 'node:assert/strict';
import { formatTextReport, lowestResult } from '../src/report.js';

const sampleReport = {
  tool: 'skilllint',
  version: '0.1.0',
  summary: {
    files: 2,
    score: 90,
    grade: 'A',
    counts: { critical: 0, high: 0, medium: 0, low: 1, info: 1 },
    passed: true,
  },
  results: [
    {
      path: 'b-demo/SKILL.md',
      score: 95,
      grade: 'A',
      findings: [],
    },
    {
      path: 'a-demo/SKILL.md',
      score: 85,
      grade: 'B',
      findings: [
        {
          ruleId: 'EXT-007',
          title: 'External URL referenced',
          category: 'external-script',
          severity: 'info',
          line: 9,
          snippet: 'See https://example.com/docs.',
          message: 'References an external URL.',
          advice: 'Confirm that the link is expected.',
        },
        {
          ruleId: 'Q-011',
          title: 'Referenced local file is missing',
          category: 'quality',
          severity: 'low',
          line: 12,
          snippet: 'Read references/missing.md first.',
          message: 'Local path "references/missing.md" does not exist.',
          advice: 'Add the file or remove the reference.',
        },
      ],
    },
  ],
};

test('lowestResult returns the lowest scoring file and breaks ties by path', () => {
  assert.equal(lowestResult([]), null);
  assert.equal(lowestResult(null), null);
  assert.equal(lowestResult(sampleReport.results).path, 'a-demo/SKILL.md');
  const tie = [
    { path: 'z/SKILL.md', score: 80 },
    { path: 'a/SKILL.md', score: 80 },
    { path: 'm/SKILL.md', score: 90 },
  ];
  assert.equal(lowestResult(tie).path, 'a/SKILL.md');
});

test('formatTextReport includes file headers, findings, snippets, advice and summary', () => {
  const output = formatTextReport(sampleReport);
  assert.match(output, /^b-demo\/SKILL\.md {2}grade A {2}score 95\/100$/m);
  assert.match(output, /^ {2}info EXT-007 a-demo\/SKILL\.md:9 /m);
  assert.match(output, /^ {2}low Q-011 a-demo\/SKILL\.md:12 /m);
  assert.match(output, /^ {6}\| See https:\/\/example\.com\/docs\.$/m);
  assert.match(output, /^ {6}advice: Add the file or remove the reference\.$/m);
  assert.match(output, /^ {2}no findings$/m);
  assert.match(output, /^Summary: 2 file\(s\), score 90\/100 \(grade A\), passed: yes$/m);
  assert.match(output, /^Counts: critical 0, high 0, medium 0, low 1, info 1$/m);
  assert.match(output, /^Lowest: a-demo\/SKILL\.md \(85\/100, grade B\)$/m);
  assert.ok(output.endsWith('\n'));
});

test('formatTextReport quiet mode prints only the summary block', () => {
  const output = formatTextReport(sampleReport, { quiet: true });
  assert.equal(output.includes('a-demo/SKILL.md  grade'), false);
  assert.equal(output.includes('EXT-007'), false);
  assert.equal(output.includes('advice:'), false);
  assert.match(output, /^Summary: 2 file\(s\), score 90\/100 \(grade A\), passed: yes$/m);
  assert.match(output, /^Counts: critical 0, high 0, medium 0, low 1, info 1$/m);
  assert.match(output, /^Lowest: a-demo\/SKILL\.md \(85\/100, grade B\)$/m);
});

test('formatTextReport explains when no files were found', () => {
  const emptyReport = {
    summary: {
      files: 0,
      score: 100,
      grade: 'A',
      counts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
      passed: true,
    },
    results: [],
  };
  const output = formatTextReport(emptyReport);
  assert.match(output, /^No SKILL\.md or AGENTS\.md files found\.$/m);
  assert.match(output, /^Summary: 0 file\(s\), score 100\/100 \(grade A\), passed: yes$/m);
  assert.equal(output.includes('Lowest:'), false);

  const quiet = formatTextReport(emptyReport, { quiet: true });
  assert.equal(quiet.includes('No SKILL.md'), false);
  assert.match(quiet, /^Summary: 0 file\(s\)/m);
});

test('formatTextReport does not mutate its input report', () => {
  const snapshot = JSON.stringify(sampleReport);
  formatTextReport(sampleReport);
  formatTextReport(sampleReport, { quiet: true });
  assert.equal(JSON.stringify(sampleReport), snapshot);
});

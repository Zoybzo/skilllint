import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SEVERITIES,
  SEVERITY_WEIGHTS,
  SEVERITY_RANK,
  MAX_COUNTED_PER_RULE,
  clamp,
  scoreFindings,
  gradeFor,
  averageScore,
  countBySeverity,
  compareSeverity,
  meetsFailThreshold,
} from '../src/scoring.js';

test('severity weights match the documented table', () => {
  assert.deepEqual(SEVERITIES, ['critical', 'high', 'medium', 'low', 'info']);
  assert.deepEqual(SEVERITY_WEIGHTS, {
    critical: 40,
    high: 20,
    medium: 8,
    low: 3,
    info: 1,
  });
});

test('clamp keeps scores inside 0..100', () => {
  assert.equal(clamp(-5), 0);
  assert.equal(clamp(0), 0);
  assert.equal(clamp(55), 55);
  assert.equal(clamp(100), 100);
  assert.equal(clamp(140), 100);
});

test('grade boundaries', () => {
  assert.equal(gradeFor(100), 'A');
  assert.equal(gradeFor(90), 'A');
  assert.equal(gradeFor(89), 'B');
  assert.equal(gradeFor(75), 'B');
  assert.equal(gradeFor(74), 'C');
  assert.equal(gradeFor(60), 'C');
  assert.equal(gradeFor(59), 'D');
  assert.equal(gradeFor(40), 'D');
  assert.equal(gradeFor(39), 'F');
  assert.equal(gradeFor(0), 'F');
});

test('no findings means a perfect score', () => {
  assert.deepEqual(scoreFindings([]), { score: 100, grade: 'A', deduction: 0 });
});

test('penalties add up and are clamped at zero', () => {
  const findings = [
    { ruleId: 'A', severity: 'critical' },
    { ruleId: 'B', severity: 'high' },
    { ruleId: 'C', severity: 'medium' },
    { ruleId: 'D', severity: 'low' },
    { ruleId: 'E', severity: 'info' },
  ];
  const result = scoreFindings(findings);
  assert.equal(result.deduction, 72);
  assert.equal(result.score, 28);
  assert.equal(result.grade, 'F');

  const many = Array.from({ length: 20 }, (_, i) => ({
    ruleId: `R${i}`,
    severity: 'critical',
  }));
  const floored = scoreFindings(many);
  assert.equal(floored.score, 0);
  assert.equal(floored.grade, 'F');
  assert.ok(floored.deduction >= 100);
});

test('only the first two findings of the same rule deduct points', () => {
  const two = [
    { ruleId: 'X', severity: 'medium' },
    { ruleId: 'X', severity: 'medium' },
  ];
  assert.equal(MAX_COUNTED_PER_RULE, 2);
  assert.equal(scoreFindings(two).deduction, 16);

  const five = Array.from({ length: 5 }, () => ({ ruleId: 'X', severity: 'medium' }));
  assert.equal(scoreFindings(five).deduction, 16);
  assert.equal(scoreFindings(five).score, 84);
  assert.equal(scoreFindings(five).grade, 'B');
});

test('deduction cap is applied per rule id independently', () => {
  const findings = [
    { ruleId: 'X', severity: 'low' },
    { ruleId: 'X', severity: 'low' },
    { ruleId: 'X', severity: 'low' },
    { ruleId: 'Y', severity: 'low' },
  ];
  assert.equal(scoreFindings(findings).deduction, 9);
  assert.equal(scoreFindings(findings).score, 91);
});

test('unknown severities do not deduct or crash', () => {
  const result = scoreFindings([{ ruleId: 'X', severity: 'bogus' }]);
  assert.equal(result.deduction, 0);
  assert.equal(result.score, 100);
});

test('averageScore rounds to the nearest integer', () => {
  assert.equal(averageScore([]), 100);
  assert.equal(averageScore([100, 100]), 100);
  assert.equal(averageScore([90, 81]), 86); // 85.5 -> 86
  assert.equal(averageScore([70, 75]), 73); // 72.5 -> 73
  assert.equal(averageScore([0, 99]), 50); // 49.5 -> 50
  assert.equal(averageScore([10, 20, 31]), 20);
});

test('countBySeverity counts every severity key, including zeros', () => {
  const counts = countBySeverity([
    { severity: 'high' },
    { severity: 'high' },
    { severity: 'info' },
  ]);
  assert.deepEqual(counts, { critical: 0, high: 2, medium: 0, low: 0, info: 1 });
  assert.deepEqual(countBySeverity([]), {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  });
});

test('compareSeverity ranks more severe values first', () => {
  assert.ok(compareSeverity('critical', 'high') < 0);
  assert.ok(compareSeverity('high', 'medium') < 0);
  assert.ok(compareSeverity('low', 'info') < 0);
  assert.equal(compareSeverity('medium', 'medium'), 0);
  assert.ok(compareSeverity('info', 'critical') > 0);
  assert.ok(SEVERITY_RANK.critical > SEVERITY_RANK.high);
});

test('meetsFailThreshold respects fail-on levels', () => {
  assert.equal(meetsFailThreshold('critical', 'high'), true);
  assert.equal(meetsFailThreshold('high', 'high'), true);
  assert.equal(meetsFailThreshold('medium', 'high'), false);
  assert.equal(meetsFailThreshold('low', 'high'), false);
  assert.equal(meetsFailThreshold('low', 'low'), true);
  assert.equal(meetsFailThreshold('info', 'info'), true);
  assert.equal(meetsFailThreshold('critical', 'none'), false);
  assert.equal(meetsFailThreshold('critical', undefined), false);
  assert.equal(meetsFailThreshold('bogus', 'high'), false);
});

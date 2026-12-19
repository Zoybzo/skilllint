export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];

export const SEVERITY_WEIGHTS = {
  critical: 40,
  high: 20,
  medium: 8,
  low: 3,
  info: 1,
};

export const SEVERITY_RANK = {
  critical: 5,
  high: 4,
  medium: 3,
  low: 2,
  info: 1,
};

export const GRADE_THRESHOLDS = [
  { grade: 'A', min: 90 },
  { grade: 'B', min: 75 },
  { grade: 'C', min: 60 },
  { grade: 'D', min: 40 },
  { grade: 'F', min: 0 },
];

// Only the first MAX_COUNTED_PER_RULE findings of the same ruleId in a single
// file deduct points. Extra findings are still reported, but do not lower the
// score further.
export const MAX_COUNTED_PER_RULE = 2;

export function clamp(value, min = 0, max = 100) {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function gradeFor(score) {
  for (const { grade, min } of GRADE_THRESHOLDS) {
    if (score >= min) return grade;
  }
  return 'F';
}

export function scoreFindings(findings) {
  const counted = new Map();
  let deduction = 0;
  for (const finding of findings) {
    const weight = SEVERITY_WEIGHTS[finding.severity];
    if (weight === undefined) continue;
    const count = counted.get(finding.ruleId) || 0;
    if (count >= MAX_COUNTED_PER_RULE) continue;
    counted.set(finding.ruleId, count + 1);
    deduction += weight;
  }
  const score = clamp(100 - deduction);
  return { score, grade: gradeFor(score), deduction };
}

export function averageScore(scores) {
  if (scores.length === 0) return 100;
  let total = 0;
  for (const score of scores) total += score;
  return Math.round(total / scores.length);
}

export function countBySeverity(findings) {
  const counts = {};
  for (const severity of SEVERITIES) counts[severity] = 0;
  for (const finding of findings) {
    if (Object.hasOwn(counts, finding.severity)) counts[finding.severity] += 1;
  }
  return counts;
}

export function meetsFailThreshold(severity, failOn) {
  if (!failOn || failOn === 'none') return false;
  const threshold = SEVERITY_RANK[failOn];
  const actual = SEVERITY_RANK[severity];
  if (threshold === undefined || actual === undefined) return false;
  return actual >= threshold;
}

export function compareSeverity(a, b) {
  return (SEVERITY_RANK[b] || 0) - (SEVERITY_RANK[a] || 0);
}

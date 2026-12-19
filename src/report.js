export function lowestResult(results) {
  if (!results || results.length === 0) return null;
  let lowest = results[0];
  for (const result of results) {
    if (result.score < lowest.score) lowest = result;
    else if (result.score === lowest.score && result.path < lowest.path) lowest = result;
  }
  return lowest;
}

export function formatTextReport(report, options = {}) {
  const quiet = Boolean(options.quiet);
  const lines = [];
  const { summary, results } = report;

  if (!quiet) {
    if (results.length === 0) {
      lines.push('No SKILL.md or AGENTS.md files found.');
      lines.push('');
    }
    for (const result of results) {
      lines.push(`${result.path}  grade ${result.grade}  score ${result.score}/100`);
      if (result.findings.length === 0) {
        lines.push('  no findings');
      }
      for (const finding of result.findings) {
        lines.push(`  ${finding.severity} ${finding.ruleId} ${result.path}:${finding.line} ${finding.message}`);
        if (finding.snippet) lines.push(`      | ${finding.snippet}`);
        lines.push(`      advice: ${finding.advice}`);
      }
      lines.push('');
    }
  }

  lines.push(
    `Summary: ${summary.files} file(s), score ${summary.score}/100 (grade ${summary.grade}), passed: ${summary.passed ? 'yes' : 'no'}`,
  );
  lines.push(
    `Counts: critical ${summary.counts.critical}, high ${summary.counts.high}, medium ${summary.counts.medium}, low ${summary.counts.low}, info ${summary.counts.info}`,
  );
  const lowest = lowestResult(results);
  if (lowest) {
    lines.push(`Lowest: ${lowest.path} (${lowest.score}/100, grade ${lowest.grade})`);
  }
  return `${lines.join('\n')}\n`;
}

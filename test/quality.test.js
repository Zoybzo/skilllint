import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { scanFile } from '../src/engine.js';
import {
  CLEAN_BODY,
  agentsContent,
  lintText,
  skillContent,
  tempDir,
  writeFiles,
} from './helpers.js';

function findingsFor(ruleId, text, options = {}) {
  return lintText(text, options).findings.filter((finding) => finding.ruleId === ruleId);
}

function rawSkill(frontmatterLines, body = CLEAN_BODY) {
  return `---\n${frontmatterLines.join('\n')}\n---\n\n${body}`;
}

function bodyWithLines(count) {
  const lines = ['# Demo Skill', '', '## Steps', '1. Do the first step carefully.', '2. Do the second step carefully.'];
  while (lines.length < count) lines.push('Additional context for this step.');
  return `${lines.join('\n')}\n`;
}

test('Q-001 flags a SKILL.md without frontmatter', () => {
  const findings = findingsFor('Q-001', CLEAN_BODY);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'high');
  assert.equal(findings[0].line, 1);
});

test('Q-001 flags an unclosed frontmatter block with a specific message', () => {
  const content = `---\nname: demo-skill\ndescription: Use when the user asks for a demo.\n\n${CLEAN_BODY}`;
  const findings = findingsFor('Q-001', content);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /never closed/);
});

test('Q-001 is skipped for AGENTS.md files', () => {
  assert.equal(findingsFor('Q-001', agentsContent(), { filePath: '/virtual/demo/AGENTS.md' }).length, 0);
});

test('Q-001 does not flag valid frontmatter', () => {
  assert.equal(findingsFor('Q-001', skillContent()).length, 0);
});

test('Q-002 flags missing or empty name and description fields', () => {
  const noDescription = findingsFor('Q-002', rawSkill(['name: demo-skill']));
  assert.equal(noDescription.length, 1);
  assert.match(noDescription[0].message, /description/);

  const noName = findingsFor('Q-002', rawSkill(['description: Use when the user asks for a demo workflow.']));
  assert.equal(noName.length, 1);
  assert.match(noName[0].message, /name/);

  const emptyBoth = findingsFor('Q-002', rawSkill(['name:', 'description:']));
  assert.equal(emptyBoth.length, 2);
});

test('Q-002 is skipped for AGENTS.md files', () => {
  assert.equal(
    findingsFor('Q-002', agentsContent(), { filePath: '/virtual/demo/AGENTS.md' }).length,
    0,
  );
});

test('Q-003 rejects invalid slugs and names over 64 characters', () => {
  for (const name of ['Demo-Skill', 'demo_skill', 'demo--skill', '-demo', 'demo skill']) {
    const findings = findingsFor('Q-003', skillContent({ name }), { dirName: name });
    assert.equal(findings.length, 1, `expected Q-003 for name: ${name}`);
    assert.equal(findings[0].severity, 'medium');
  }

  const longName = 'a'.repeat(65);
  const long = findingsFor('Q-003', skillContent({ name: longName }), { dirName: longName });
  assert.equal(long.length, 1);
  assert.match(long[0].message, /maximum 64/);

  const maxName = 'a'.repeat(64);
  assert.equal(findingsFor('Q-003', skillContent({ name: maxName }), { dirName: maxName }).length, 0);
});

test('Q-003 accepts normal lowercase hyphenated names', () => {
  const content = skillContent({ name: 'demo-skill-2' });
  assert.equal(findingsFor('Q-003', content, { dirName: 'demo-skill-2' }).length, 0);
  assert.equal(findingsFor('Q-004', content, { dirName: 'demo-skill-2' }).length, 0);
});

test('Q-004 flags a name that differs from the directory', () => {
  const content = skillContent({ name: 'other-name' });
  const findings = findingsFor('Q-004', content);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /other-name/);
  assert.match(findings[0].message, /demo-skill/);
});

test('Q-004 does not flag a matching directory name', () => {
  assert.equal(findingsFor('Q-004', skillContent()).length, 0);
});

test('Q-005 flags descriptions shorter than 20 or longer than 1024 characters', () => {
  const short = findingsFor('Q-005', skillContent({ description: 'Too short.' }));
  assert.equal(short.length, 1);
  assert.match(short[0].message, /too short/i);

  const longDescription = `Use when the user asks. ${'a'.repeat(1025)}`;
  const long = findingsFor('Q-005', skillContent({ description: longDescription }));
  assert.equal(long.length, 1);
  assert.match(long[0].message, /too long/i);

  const minimum = findingsFor('Q-005', skillContent({ description: 'Use when a user asks.' }), {
    dirName: 'demo-skill',
  });
  assert.equal(minimum.length, 0);
});

test('Q-005 accepts descriptions within range', () => {
  assert.equal(findingsFor('Q-005', skillContent()).length, 0);
});

test('Q-006 flags descriptions without a trigger scenario', () => {
  const findings = findingsFor(
    'Q-006',
    skillContent({ description: 'A thorough helper for managing project changelogs and releases.' }),
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'low');
});

test('Q-006 accepts trigger phrases in English and Chinese', () => {
  const en = skillContent({ description: 'Use this skill when the user asks to write release notes.' });
  assert.equal(findingsFor('Q-006', en).length, 0);

  const zh = skillContent({ description: '当用户需要整理项目变更日志时使用此技能。' });
  assert.equal(findingsFor('Q-006', zh).length, 0);

  const loadWhen = skillContent({
    description: 'Summarize a plan. Load when a writer cannot decide what happens next.',
  });
  assert.equal(findingsFor('Q-006', loadWhen).length, 0);
});

test('Q-007 flags a body shorter than 80 characters', () => {
  const findings = findingsFor('Q-007', skillContent({ body: '# Hi\n\nShort.\n' }));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'medium');
});

test('Q-007 does not flag a body of 80 characters or more', () => {
  const body = `# Demo\n\n${'a'.repeat(80)}\n`;
  assert.equal(findingsFor('Q-007', skillContent({ body })).length, 0);
});

test('Q-008 flags bodies longer than 500 lines and accepts 500', () => {
  const atLimit = skillContent({ body: bodyWithLines(500) });
  assert.equal(findingsFor('Q-008', atLimit).length, 0);

  const over = skillContent({ body: bodyWithLines(501) });
  const findings = findingsFor('Q-008', over);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'low');
  assert.match(findings[0].message, /501 lines/);
});

test('Q-009 flags a body with no Markdown heading', () => {
  const body = '1. First step for the task.\n2. Second step for the task.\n3. Third step for the task.\n';
  const findings = findingsFor('Q-009', skillContent({ body }));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'low');
});

test('Q-009 accepts headings at several levels', () => {
  assert.equal(findingsFor('Q-009', skillContent()).length, 0);
  const h2 = `## Workflow\n\n${'Details '.repeat(20)}\n\n- First item\n- Second item\n`;
  assert.equal(findingsFor('Q-009', skillContent({ body: h2 })).length, 0);
});

test('Q-010 flags a body with no example, code block, or step list', () => {
  const body = `# Demo\n\nThis skill explains the concepts in prose and describes the overall behavior in several paragraphs of plain text.\n`;
  const findings = findingsFor('Q-010', skillContent({ body }));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'low');
});

test('Q-010 accepts examples, code blocks, and lists', () => {
  const fenced = `# Demo\n\n${'Context '.repeat(15)}\n\n\`\`\`sh\necho hello\n\`\`\`\n`;
  assert.equal(findingsFor('Q-010', skillContent({ body: fenced })).length, 0);

  const bullets = `# Demo\n\n${'Context '.repeat(15)}\n\n- First point\n- Second point\n`;
  assert.equal(findingsFor('Q-010', skillContent({ body: bullets })).length, 0);

  const example = `# Demo\n\n${'Context '.repeat(15)}\n\nExample output goes here.\n`;
  assert.equal(findingsFor('Q-010', skillContent({ body: example })).length, 0);
});

test('Q-011 flags missing local relative references and ignores existing ones', (t) => {
  const root = tempDir(t);
  const skillDir = path.join(root, 'demo-skill');
  writeFiles(root, {
    'demo-skill/references/guide.md': '# Guide\n',
    'demo-skill/SKILL.md': skillContent({
      body: `# Demo\n\n## Steps\n\n1. Read references/guide.md and references/missing.md before starting.\n2. Run ./scripts/run.sh to finish the task, see also docs/nope.md.\n\nSee https://example.com/docs/guide.md for details and scripts/*.sh for globs.\n`,
    }),
  });

  const result = scanFile(path.join(skillDir, 'SKILL.md'), { displayPath: 'demo-skill/SKILL.md' });
  const findings = result.findings.filter((finding) => finding.ruleId === 'Q-011');
  const messages = findings.map((finding) => finding.message);
  assert.equal(findings.length, 3);
  assert.ok(messages.some((message) => message.includes('references/missing.md')));
  assert.ok(messages.some((message) => message.includes('./scripts/run.sh')));
  assert.ok(messages.some((message) => message.includes('docs/nope.md')));
  assert.ok(!messages.some((message) => message.includes('references/guide.md')));
  assert.ok(!messages.some((message) => message.includes('https://')));
  assert.ok(!messages.some((message) => message.includes('scripts/*.sh')));
  assert.equal(findings[0].severity, 'low');
});

test('Q-011 ignores placeholders, fenced blocks, and repository examples', (t) => {
  const root = tempDir(t);
  const skillDir = path.join(root, 'demo-skill');
  writeFiles(root, {
    'demo-skill/SKILL.md': skillContent({
      body: `# Demo\n\n## Steps\n\n1. Read references/<name>.md and examples/task-plan.md in the repository.\n2. Check scripts/{{script}}.sh and ./local/${'${FILE}'}.md.\n\n\`\`\`sh\ncat references/not-checked.md\n\`\`\`\n\nExample: run scripts/demo.sh after creating it.\n`,
    }),
  });
  const result = scanFile(path.join(skillDir, 'SKILL.md'), { displayPath: 'demo-skill/SKILL.md' });
  const messages = result.findings
    .filter((finding) => finding.ruleId === 'Q-011')
    .map((finding) => finding.message);
  // Only the explicit example path is a real reference (it is missing).
  assert.deepEqual(messages, ['Referenced local path "scripts/demo.sh" does not exist.']);
});

test('Q-011 caps reported findings at five per file', (t) => {
  const root = tempDir(t);
  const skillDir = path.join(root, 'demo-skill');
  const refs = Array.from({ length: 8 }, (_, i) => `./missing-${i}.md`).join(' ');
  writeFiles(root, {
    'demo-skill/SKILL.md': skillContent({ body: `# Demo\n\n## Steps\n\n1. Read ${refs} carefully.\n2. Finish.\n` }),
  });
  const result = scanFile(path.join(skillDir, 'SKILL.md'), { displayPath: 'demo-skill/SKILL.md' });
  assert.equal(result.findings.filter((finding) => finding.ruleId === 'Q-011').length, 5);
});

test('AGENTS.md skips SKILL.md frontmatter rules but keeps basic quality checks', () => {
  const agentsPath = '/virtual/demo/AGENTS.md';
  const clean = lintText(agentsContent(), { filePath: agentsPath });
  assert.deepEqual(clean.findings, []);
  assert.equal(clean.score, 100);

  const short = lintText('Just a short note.', { filePath: agentsPath });
  const ids = short.findings.map((finding) => finding.ruleId);
  assert.ok(ids.includes('Q-007'));
  assert.ok(ids.includes('Q-009'));
  assert.ok(ids.includes('Q-010'));
  for (const skipped of ['Q-001', 'Q-002', 'Q-003', 'Q-004', 'Q-005', 'Q-006']) {
    assert.equal(ids.includes(skipped), false, `AGENTS.md should not trigger ${skipped}`);
  }
});

test('Q-008, Q-009, Q-010 also apply to AGENTS.md bodies', () => {
  const agentsPath = '/virtual/demo/AGENTS.md';
  const noHeading = `1. First step.\n2. Second step.\n3. Third step.\n${'Details '.repeat(12)}\n`;
  const ids = lintText(noHeading, { filePath: agentsPath }).findings.map((f) => f.ruleId);
  assert.ok(ids.includes('Q-009'));
  assert.equal(ids.includes('Q-010'), false);
  assert.equal(ids.includes('Q-007'), false);
});

test('a clean skill passes every quality rule with a perfect score', () => {
  const result = lintText(skillContent());
  assert.deepEqual(result.findings, []);
  assert.equal(result.score, 100);
  assert.equal(result.grade, 'A');
});

test('frontmatter itself can be linted in a file without body issues', () => {
  // A description split over a folded scalar must still be checked correctly.
  const content = [
    '---',
    'name: demo-skill',
    'description: >',
    '  Use when the user asks for a demo workflow',
    '  and wants a short summary.',
    '---',
    '',
    CLEAN_BODY,
  ].join('\n');
  const result = lintText(content);
  assert.deepEqual(result.findings, []);
});

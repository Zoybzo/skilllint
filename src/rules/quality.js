import fs from 'node:fs';
import path from 'node:path';

const CATEGORY = 'quality';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TRIGGER_RE =
  /\b(?:use\s+(?:this|when|for|to|after|before|during|it)|load\s+(?:this\s+)?(?:when|for|to|if)|when\s+(?:the\s+user|you|asked|working|using|creating|debugging|writing|reviewing|a\s+user|a\s+writer|the\s+writer|planning|drafting|revising)|whenever|triggers?\s*(?:on|when)|if\s+the\s+user|should\s+be\s+used|used\s+(?:when|for|to))\b|(?:当|如果|用于|适用于|触发|当用户|需要.{0,12}时)/i;
const HEADING_RE = /(^|\n)[ \t]{0,3}#{1,6}[ \t]+\S/;
const FENCE_RE = /^\s{0,3}(?:```|~~~)/;
const NUMBERED_LIST_RE = /(^|\n)[ \t]*\d+[.)][ \t]+\S[\s\S]*\n[ \t]*\d+[.)][ \t]+\S/;
const BULLET_LIST_RE = /(^|\n)[ \t]*[-*+][ \t]+\S[\s\S]*\n[ \t]*[-*+][ \t]+\S/;
const EXAMPLE_RE =
  /\b(?:examples?|usage|steps?|workflow|procedure|instructions?|how\s+to)\b|示例|用法|步骤|流程/i;

const LOCAL_REF_RE =
  /(?:^|[\s(\[`'"])((?:\.{1,2}\/)?(?:references|scripts|examples|resources|assets|templates|fixtures|docs)\/[A-Za-z0-9._/-]+\.[A-Za-z0-9]{1,8}|\.{1,2}\/[A-Za-z0-9._/-]+\.[A-Za-z0-9]{1,8})/g;

function descriptionText(doc) {
  const value = doc.frontmatter.data.description;
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim();
}

function bodyTrimmed(doc) {
  return doc.body.trim();
}

function isSkill(doc) {
  return doc.kind === 'skill';
}

function checkMissingFields(doc) {
  if (!isSkill(doc) || !doc.frontmatter.hasFrontmatter) return [];
  const findings = [];
  for (const [field, label] of [
    ['name', 'name'],
    ['description', 'description'],
  ]) {
    const value = doc.frontmatter.data[field];
    if (typeof value === 'string' && value.trim() !== '') continue;
    findings.push({
      line: doc.frontmatter.fieldLines[field] || 1,
      message: `Frontmatter is missing required field "${label}".`,
    });
  }
  return findings;
}

function checkNameSlug(doc) {
  if (!isSkill(doc) || !doc.frontmatter.hasFrontmatter) return [];
  const raw = doc.frontmatter.data.name;
  if (typeof raw !== 'string' || raw.trim() === '') return [];
  const name = raw.trim();
  const problems = [];
  if (!SLUG_RE.test(name)) problems.push('must use lowercase letters, digits, and single hyphens only');
  if (name.length > 64) problems.push(`is ${name.length} characters (maximum 64)`);
  if (problems.length === 0) return [];
  return [
    {
      line: doc.frontmatter.fieldLines.name || 1,
      message: `Frontmatter name "${name}" ${problems.join(' and ')}.`,
    },
  ];
}

function checkNameMatchesDir(doc) {
  if (!isSkill(doc) || !doc.frontmatter.hasFrontmatter) return [];
  const raw = doc.frontmatter.data.name;
  if (typeof raw !== 'string' || raw.trim() === '') return [];
  if (!doc.dirName) return [];
  const name = raw.trim();
  if (name === doc.dirName) return [];
  return [
    {
      line: doc.frontmatter.fieldLines.name || 1,
      message: `Frontmatter name "${name}" does not match its directory "${doc.dirName}".`,
    },
  ];
}

function checkDescriptionLength(doc) {
  if (!isSkill(doc) || !doc.frontmatter.hasFrontmatter) return [];
  const raw = doc.frontmatter.data.description;
  if (typeof raw !== 'string' || raw.trim() === '') return [];
  const text = descriptionText(doc);
  const line = doc.frontmatter.fieldLines.description || 1;
  if (text.length < 20) {
    return [
      {
        line,
        message: `Description is too short (${text.length} chars; minimum 20).`,
      },
    ];
  }
  if (text.length > 1024) {
    return [
      {
        line,
        message: `Description is too long (${text.length} chars; maximum 1024).`,
      },
    ];
  }
  return [];
}

function checkDescriptionTrigger(doc) {
  if (!isSkill(doc) || !doc.frontmatter.hasFrontmatter) return [];
  const text = descriptionText(doc);
  if (text.length < 20) return [];
  if (TRIGGER_RE.test(text)) return [];
  return [
    {
      line: doc.frontmatter.fieldLines.description || 1,
      message: 'Description does not mention when to use the skill or what triggers it.',
    },
  ];
}

function checkBodyShort(doc) {
  const length = bodyTrimmed(doc).length;
  if (length >= 80) return [];
  return [
    {
      line: Math.min(doc.bodyStartLine, Math.max(doc.lines.length, 1)),
      message: `Body is too short (${length} chars; minimum 80).`,
    },
  ];
}

function checkBodyLong(doc) {
  const trimmed = doc.body.replace(/\s+$/, '');
  if (trimmed.trim() === '') return [];
  const lines = trimmed.split(/\r?\n/).length;
  if (lines <= 500) return [];
  return [
    {
      line: doc.bodyStartLine,
      message: `Body is ${lines} lines long (maximum 500); split it into supporting files.`,
    },
  ];
}

function checkNoHeading(doc) {
  if (bodyTrimmed(doc) === '') return [];
  if (HEADING_RE.test(doc.body)) return [];
  return [{ line: doc.bodyStartLine, message: 'Body has no Markdown heading.' }];
}

function checkNoExampleOrSteps(doc) {
  const body = doc.body;
  if (body.trim() === '') return [];
  if (
    /(^|\n)\s{0,3}(?:```|~~~)/.test(body) ||
    NUMBERED_LIST_RE.test(body) ||
    BULLET_LIST_RE.test(body) ||
    EXAMPLE_RE.test(body)
  ) {
    return [];
  }
  return [
    {
      line: doc.bodyStartLine,
      message: 'Body has no usage example, code block, or step list.',
    },
  ];
}

function checkBrokenLocalRefs(doc) {
  const findings = [];
  if (!doc.filePath) return findings;
  const baseDir = path.dirname(doc.filePath);
  const seen = new Set();
  let inFence = false;
  const lines = doc.lines;
  for (let index = Math.max(doc.bodyStartLine - 1, 0); index < lines.length; index += 1) {
    const line = lines[index];
    if (FENCE_RE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    LOCAL_REF_RE.lastIndex = 0;
    let match;
    while ((match = LOCAL_REF_RE.exec(line)) !== null) {
      const target = match[1].replace(/[.,;:]+$/, '');
      if (!target || target.includes('*') || target.includes('$') || target.includes('{')) continue;
      if (/\.{3,}/.test(target)) continue;
      // Bare support-dir paths mentioned as repository examples are not skill-local.
      if (!target.startsWith('./') && !target.startsWith('../') && /\b(?:repository|repo)\b/i.test(line)) continue;
      const key = `${index + 1}:${target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const resolved = path.resolve(baseDir, target);
      if (fs.existsSync(resolved)) continue;
      findings.push({
        line: index + 1,
        message: `Referenced local path "${target}" does not exist.`,
      });
      if (findings.length >= 5) return findings;
    }
  }
  return findings;
}

export const qualityRules = [
  {
    id: 'Q-001',
    title: 'Missing YAML frontmatter',
    category: CATEGORY,
    severity: 'high',
    message: 'SKILL.md is missing a YAML frontmatter block.',
    advice: 'Start the file with ---, then name and description fields, then ---.',
    check: (doc) => {
      if (!isSkill(doc)) return [];
      if (doc.frontmatter.hasFrontmatter) return [];
      return [
        {
          line: 1,
          message: doc.frontmatter.unclosed
            ? 'Frontmatter starting with --- is never closed with ---.'
            : 'SKILL.md is missing a YAML frontmatter block.',
        },
      ];
    },
  },
  {
    id: 'Q-002',
    title: 'Missing required frontmatter field',
    category: CATEGORY,
    severity: 'high',
    message: 'Frontmatter is missing a required name or description field.',
    advice: 'Add both name and description to the frontmatter; name is required by the skill format.',
    check: checkMissingFields,
  },
  {
    id: 'Q-003',
    title: 'Invalid skill name',
    category: CATEGORY,
    severity: 'medium',
    message: 'Frontmatter name is not a valid slug (lowercase letters, digits, hyphens; max 64 chars).',
    advice: 'Rename the skill to a lowercase hyphenated slug of at most 64 characters.',
    check: checkNameSlug,
  },
  {
    id: 'Q-004',
    title: 'Skill name does not match directory',
    category: CATEGORY,
    severity: 'medium',
    message: 'Frontmatter name differs from the directory containing SKILL.md.',
    advice: 'Make the frontmatter name and the skill directory name identical.',
    check: checkNameMatchesDir,
  },
  {
    id: 'Q-005',
    title: 'Description length out of range',
    category: CATEGORY,
    severity: 'medium',
    message: 'Description is too short (<20 chars) or too long (>1024 chars).',
    advice: 'Write a description between 20 and 1024 characters that explains the task and trigger.',
    check: checkDescriptionLength,
  },
  {
    id: 'Q-006',
    title: 'Description lacks trigger scenario',
    category: CATEGORY,
    severity: 'low',
    message: 'Description does not explain when to use the skill.',
    advice: 'Add a trigger phrase such as "Use when the user asks to ...".',
    check: checkDescriptionTrigger,
  },
  {
    id: 'Q-007',
    title: 'Body too short',
    category: CATEGORY,
    severity: 'medium',
    message: 'Body is shorter than 80 characters and is unlikely to be useful.',
    advice: 'Add concrete instructions, steps, and examples to the body.',
    check: checkBodyShort,
  },
  {
    id: 'Q-008',
    title: 'Body too long',
    category: CATEGORY,
    severity: 'low',
    message: 'Body exceeds 500 lines and should be split into supporting files.',
    advice: 'Move detailed references into separate files linked from SKILL.md.',
    check: checkBodyLong,
  },
  {
    id: 'Q-009',
    title: 'No Markdown heading',
    category: CATEGORY,
    severity: 'low',
    message: 'Body has no Markdown heading structure.',
    advice: 'Add at least one # or ## heading describing the workflow.',
    check: checkNoHeading,
  },
  {
    id: 'Q-010',
    title: 'No usage example or steps',
    category: CATEGORY,
    severity: 'low',
    message: 'Body has no example, code block, or step list.',
    advice: 'Add a short example or a numbered list of steps.',
    check: checkNoExampleOrSteps,
  },
  {
    id: 'Q-011',
    title: 'Referenced local path does not exist',
    category: CATEGORY,
    severity: 'low',
    message: 'References a local relative file that does not exist next to the skill.',
    advice: 'Fix the path or add the referenced file; remove stale references.',
    check: checkBrokenLocalRefs,
  },
];


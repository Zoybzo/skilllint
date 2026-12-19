// Minimal YAML frontmatter parser. It understands the subset needed by
// SKILL.md files: top-level `key: value` pairs, quoted strings, folded/literal
// block scalars and indented continuation lines. Nested mappings (for example
// `metadata:`) are ignored on purpose.

const KEY_RE = /^([A-Za-z0-9_-]+)\s*:(.*)$/;
const BLOCK_SCALAR_RE = /^[>|][+-]?\d*$/;

function stripQuotes(value) {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      const inner = trimmed.slice(1, -1);
      if (first === '"') {
        return inner
          .replace(/\\n/g, '\n')
          .replace(/\\t/g, '\t')
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\');
      }
      return inner.replace(/''/g, "'");
    }
  }
  return trimmed;
}

function isIndented(line) {
  return /^[ \t]/.test(line);
}

function collectBlockScalar(lines, startIndex, header) {
  const collected = [];
  let i = startIndex;
  for (; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === '') {
      collected.push('');
      continue;
    }
    if (!isIndented(line)) break;
    collected.push(line);
  }
  // Strip the indentation of the first non-empty line.
  let indent = null;
  for (const line of collected) {
    if (line.trim() === '') continue;
    const match = line.match(/^[ \t]+/);
    const width = match ? match[0].length : 0;
    if (indent === null || width < indent) indent = width;
  }
  const strip = indent === null ? 0 : indent;
  const stripped = collected.map((line) => (line.trim() === '' ? '' : line.slice(strip)));
  // Drop trailing empty lines, like YAML chomping.
  while (stripped.length > 0 && stripped[stripped.length - 1] === '') stripped.pop();
  const folded = header.startsWith('>');
  if (folded) {
    // Fold single newlines into spaces; blank lines become paragraph breaks.
    return {
      value: stripped
        .join('\n')
        .replace(/([^\n])\n(?=[^\n])/g, '$1 ')
        .replace(/\n+/g, '\n')
        .trim(),
      nextIndex: i,
    };
  }
  return { value: stripped.join('\n').trim(), nextIndex: i };
}

export function parseFrontmatter(content) {
  const lines = content.split(/\r?\n/);
  const firstLine = lines[0] ?? '';
  const empty = {
    hasFrontmatter: false,
    unclosed: false,
    data: {},
    fieldLines: {},
    raw: '',
    body: content,
    bodyStartLine: 1,
    endLine: 0,
  };
  if (firstLine.trim() !== '---') return empty;

  let end = -1;
  for (let i = 1; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed === '---' || trimmed === '...') {
      end = i;
      break;
    }
  }
  if (end === -1) {
    return { ...empty, unclosed: true };
  }

  const data = {};
  const fieldLines = {};
  let i = 1;
  while (i < end) {
    const line = lines[i];
    if (line.trim() === '' || line.trim().startsWith('#')) {
      i += 1;
      continue;
    }
    if (isIndented(line)) {
      // Nested mapping or stray indented line; skip.
      i += 1;
      continue;
    }
    const match = line.match(KEY_RE);
    if (!match) {
      i += 1;
      continue;
    }
    const key = match[1];
    const rawValue = match[2].trim();
    fieldLines[key] = i + 1;

    if (BLOCK_SCALAR_RE.test(rawValue)) {
      const block = collectBlockScalar(lines, i + 1, rawValue);
      data[key] = block.value;
      // Fill fieldLines for continuation lines as well (not required, but useful).
      i = Math.min(block.nextIndex, end);
      continue;
    }

    if (rawValue === '') {
      // Empty value or a nested mapping; keep the key with an empty value and
      // skip indented children.
      let j = i + 1;
      while (j < end && isIndented(lines[j])) j += 1;
      data[key] = '';
      i = j;
      continue;
    }

    // Plain or quoted scalar, possibly continued on indented lines.
    let value = rawValue;
    let j = i + 1;
    while (j < end && isIndented(lines[j]) && lines[j].trim() !== '') {
      value += ` ${lines[j].trim()}`;
      j += 1;
    }
    data[key] = stripQuotes(value);
    i = j;
  }

  // Skip blank separator lines between the closing delimiter and the body so
  // body line counts and body-relative rule positions start at real content.
  const rawBodyLines = lines.slice(end + 1);
  let bodyOffset = 0;
  while (bodyOffset < rawBodyLines.length && rawBodyLines[bodyOffset].trim() === '') {
    bodyOffset += 1;
  }
  const bodyLines = rawBodyLines.slice(bodyOffset);
  return {
    hasFrontmatter: true,
    unclosed: false,
    data,
    fieldLines,
    raw: lines.slice(1, end).join('\n'),
    body: bodyLines.join('\n'),
    bodyStartLine: end + 2 + bodyOffset,
    endLine: end + 1,
  };
}

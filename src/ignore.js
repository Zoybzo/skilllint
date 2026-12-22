// Inline suppression directives, written as HTML comments:
//   <!-- skilllint-disable-next-line RULE_ID[, RULE_ID...] -->
//   <!-- skilllint-disable-line RULE_ID -->
//   <!-- skilllint-disable [RULE_ID...] -->  ... <!-- skilllint-enable [RULE_ID...] -->
// Omitting rule IDs means "all rules".

const DIRECTIVE_RE = /<!--\s*skilllint-(disable-next-line|disable-line|disable|enable)(?:\s+([\s\S]*?))?\s*-->/g;

function lineNumberAt(content, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (content.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function parseIds(rawText) {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return { all: true, ids: new Set() };
  const tokens = trimmed
    .split(/[\s,]+/)
    .map((token) => token.trim().toUpperCase())
    .filter(Boolean);
  if (tokens.length === 0 || tokens.includes('*')) return { all: true, ids: new Set() };
  return { all: false, ids: new Set(tokens) };
}

function jsonCommentEntries(content) {
  const entries = [];
  const directiveRe = /^\s*skilllint-(disable-next-line|disable-line|disable|enable)(?:\s+([\s\S]*?))?\s*$/;
  let line = 1;
  let i = 0;
  while (i < content.length) {
    const ch = content[i];
    if (ch === '\n') {
      line += 1;
      i += 1;
      continue;
    }
    if (ch === '"') {
      i += 1;
      while (i < content.length) {
        const c = content[i];
        if (c === '\\') {
          if (content[i + 1] === '\n') line += 1;
          i += 2;
          continue;
        }
        if (c === '"') {
          i += 1;
          break;
        }
        if (c === '\n') line += 1;
        i += 1;
      }
      continue;
    }
    if (ch === '/' && content[i + 1] === '/') {
      const start = i;
      let end = content.indexOf('\n', i);
      if (end === -1) end = content.length;
      const body = content.slice(start + 2, end);
      const match = directiveRe.exec(body);
      if (match) {
        entries.push({ kind: match[1], rawIds: match[2], startLine: line, endLine: line });
      }
      i = end;
      continue;
    }
    if (ch === '/' && content[i + 1] === '*') {
      const start = i;
      const startLine = line;
      let end = content.indexOf('*/', i + 2);
      if (end === -1) end = content.length;
      else end += 2;
      const rawBody = content.slice(start + 2, end).replace(/\*\/$/, '');
      for (let k = start; k < end; k += 1) {
        if (content[k] === '\n') line += 1;
      }
      const body = rawBody
        .split(/\r?\n/)
        .map((part) => part.replace(/^\s*\*?\s?/, '').trim())
        .join(' ')
        .trim();
      const match = directiveRe.exec(body);
      if (match) {
        entries.push({ kind: match[1], rawIds: match[2], startLine, endLine: line });
      }
      i = end;
      continue;
    }
    i += 1;
  }
  return entries;
}

function scriptLineCommentEntries(content) {
  const entries = [];
  const directiveRe = /^\s*skilllint-(disable-next-line|disable-line|disable|enable)(?:\s+([\s\S]*?))?\s*$/;
  const lines = content.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const body = lines[index];
    let quote = null;
    let comment = null;
    for (let i = 0; i < body.length; i += 1) {
      const ch = body[i];
      if (quote) {
        if (ch === '\\' && quote !== "'") {
          i += 1;
          continue;
        }
        if (ch === '`' && quote === '"') {
          i += 1;
          continue;
        }
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }
      if (ch === '#') {
        comment = body.slice(i + 1);
        break;
      }
      if (ch === '/' && body[i + 1] === '/') {
        comment = body.slice(i + 2);
        break;
      }
    }
    if (comment === null) continue;
    const match = directiveRe.exec(comment);
    if (!match) continue;
    const line = index + 1;
    entries.push({
      kind: match[1],
      rawIds: match[2],
      startLine: line,
      endLine: line,
    });
  }
  return entries;
}

export function parseIgnoreDirectives(content, options = {}) {
  const lineCount = content.split(/\r?\n/).length;
  const lineOnly = new Map();
  const blockEvents = new Map();

  let entries = [];
  if (options.json) {
    entries = jsonCommentEntries(content);
  } else if (options.lineComments) {
    entries = scriptLineCommentEntries(content);
  } else {
    DIRECTIVE_RE.lastIndex = 0;
    let match;
    while ((match = DIRECTIVE_RE.exec(content)) !== null) {
      entries.push({
        kind: match[1],
        rawIds: match[2],
        startLine: lineNumberAt(content, match.index),
        endLine: lineNumberAt(content, match.index + match[0].length - 1),
      });
    }
  }

  for (const entry of entries) {
    const { kind, startLine, endLine } = entry;
    const { all, ids } = parseIds(entry.rawIds);
    const state = { all, ids };

    if (kind === 'disable-next-line') {
      const target = endLine + 1;
      if (!lineOnly.has(target)) lineOnly.set(target, []);
      lineOnly.get(target).push(state);
    } else if (kind === 'disable-line') {
      if (!lineOnly.has(startLine)) lineOnly.set(startLine, []);
      lineOnly.get(startLine).push(state);
    } else {
      if (!blockEvents.has(startLine)) blockEvents.set(startLine, []);
      blockEvents.get(startLine).push({ kind, ...state });
    }
  }

  // Build a per-line snapshot of block disable/enable state.
  const blockStates = new Array(lineCount + 2);
  let allDisabled = false;
  const disabledIds = new Set();
  const enabledWhileAll = new Set();

  for (let line = 1; line <= lineCount; line += 1) {
    const events = blockEvents.get(line);
    if (events) {
      for (const event of events) {
        if (event.kind === 'disable') {
          if (event.all) {
            allDisabled = true;
            enabledWhileAll.clear();
            disabledIds.clear();
          } else if (allDisabled) {
            for (const id of event.ids) enabledWhileAll.delete(id);
          } else {
            for (const id of event.ids) disabledIds.add(id);
          }
        } else if (event.kind === 'enable') {
          if (event.all) {
            allDisabled = false;
            enabledWhileAll.clear();
            disabledIds.clear();
          } else if (allDisabled) {
            for (const id of event.ids) enabledWhileAll.add(id);
          } else {
            for (const id of event.ids) disabledIds.delete(id);
          }
        }
      }
    }
    blockStates[line] = {
      all: allDisabled,
      enabled: new Set(enabledWhileAll),
      ids: new Set(disabledIds),
    };
  }

  function isSuppressed(line, ruleId) {
    const id = String(ruleId).toUpperCase();
    const perLine = lineOnly.get(line);
    if (perLine) {
      for (const entry of perLine) {
        if (entry.all || entry.ids.has(id)) return true;
      }
    }
    const state = blockStates[Math.min(Math.max(line, 1), lineCount)];
    if (!state) return false;
    if (state.all) return !state.enabled.has(id);
    return state.ids.has(id);
  }

  return { isSuppressed };
}

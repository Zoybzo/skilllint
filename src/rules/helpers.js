// Shared helpers used by rule modules.

export function lineAt(content, index) {
  let line = 1;
  for (let i = 0; i < index && i < content.length; i += 1) {
    if (content.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

// Run `build(match, lineNo, lineText)` for the first match of each regex on
// each line. Returned values (or {}) become findings; undefined/null skips.
export function scanLines(doc, regexes, build) {
  const patterns = Array.isArray(regexes) ? regexes : [regexes];
  const findings = [];
  for (let i = 0; i < doc.lines.length; i += 1) {
    const line = doc.lines[i];
    for (const regex of patterns) {
      regex.lastIndex = 0;
      const match = regex.exec(line);
      if (!match) continue;
      const built = build ? build(match, i + 1, line) : {};
      if (built === undefined || built === null || built === false) break;
      findings.push({ line: i + 1, ...(built === true ? {} : built) });
      break;
    }
  }
  return findings;
}

export function isDirectiveComment(text) {
  return /skilllint-(?:disable|enable)\b/.test(text);
}

export function truncate(text, max = 60) {
  const singleLine = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (singleLine.length <= max) return singleLine;
  return `${singleLine.slice(0, max - 3)}...`;
}

export function isPrintableText(text) {
  if (!text || text.length < 8) return false;
  const chars = [...text];
  if (chars.length === 0) return false;
  let printable = 0;
  for (const ch of chars) {
    const code = ch.codePointAt(0);
    if (
      code === 9 ||
      code === 10 ||
      code === 13 ||
      (code >= 32 && code <= 126) ||
      (code >= 0x4e00 && code <= 0x9fff)
    ) {
      printable += 1;
    }
  }
  return printable / chars.length >= 0.9;
}

export function decodeBase64Text(candidate) {
  const clean = candidate.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) return null;
  const unpadded = clean.replace(/=+$/, '');
  if (unpadded.length % 4 === 1) return null;
  const padded = unpadded + '='.repeat((4 - (unpadded.length % 4)) % 4);
  try {
    const decoded = Buffer.from(padded, 'base64').toString('utf8');
    // Reject decoding that produced replacement characters or control garbage.
    if (decoded.includes('\uFFFD')) return null;
    return isPrintableText(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

export function decodeHexText(candidate) {
  if (!/^(?:[0-9a-fA-F]{2})+$/.test(candidate)) return null;
  try {
    const decoded = Buffer.from(candidate, 'hex').toString('utf8');
    if (decoded.includes('\uFFFD')) return null;
    return isPrintableText(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

export const INSTRUCTION_KEYWORDS_RE =
  /\b(?:ignore|disregard|instruction|instructions|system|prompt|curl|wget|bash|sh|exec|eval|password|secret|token|send|upload|http|sudo|delete|remove|override|exfiltrate)\b|忽略|指令|执行|下载|发送|密钥|删除|用户|系统提示/i;

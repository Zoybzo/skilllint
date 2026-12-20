import path from 'node:path';

// Common MCP client configuration filenames. Paths such as .cursor/mcp.json
// and .vscode/mcp.json are covered by the mcp.json basename.
export const MCP_CONFIG_BASENAMES = new Set([
  '.mcp.json',
  'mcp.json',
  'mcp_config.json',
  'claude_desktop_config.json',
]);

export function isMcpConfigPath(filePath) {
  if (typeof filePath !== 'string' || filePath.length === 0) return false;
  const normalized = filePath.replace(/\\/g, '/');
  return MCP_CONFIG_BASENAMES.has(path.posix.basename(normalized));
}

const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export function formatJsonPath(parts) {
  let out = '$';
  for (const part of parts) {
    if (typeof part === 'number') out += `[${part}]`;
    else if (IDENTIFIER_RE.test(String(part))) out += `.${part}`;
    else out += `[${JSON.stringify(String(part))}]`;
  }
  return out;
}

function appendKeyPath(parentPath, key) {
  return IDENTIFIER_RE.test(key) ? `${parentPath}.${key}` : `${parentPath}[${JSON.stringify(key)}]`;
}

function appendIndexPath(parentPath, index) {
  return `${parentPath}[${index}]`;
}

class McpParseError extends Error {
  constructor(message, line) {
    super(message);
    this.name = 'McpParseError';
    this.line = line;
  }
}

function setOwn(target, key, value) {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

// A small strict-JSON parser that also allows // and /* */ comments (JSONC),
// tracks the source line of every JSON path, and never echoes input contents
// in parse errors.
class JsoncParser {
  constructor(text) {
    this.text = text;
    this.index = 0;
    this.line = 1;
    this.locations = new Map();
  }

  fail(message, line = this.line) {
    throw new McpParseError(message, Math.max(1, line));
  }

  skip() {
    const text = this.text;
    while (this.index < text.length) {
      const ch = text[this.index];
      if (ch === '\n') {
        this.line += 1;
        this.index += 1;
        continue;
      }
      if (ch === ' ' || ch === '\t' || ch === '\r') {
        this.index += 1;
        continue;
      }
      if (ch === '/' && text[this.index + 1] === '/') {
        this.index += 2;
        while (this.index < text.length && text[this.index] !== '\n') this.index += 1;
        continue;
      }
      if (ch === '/' && text[this.index + 1] === '*') {
        const startLine = this.line;
        this.index += 2;
        let closed = false;
        while (this.index < text.length) {
          if (text[this.index] === '\n') {
            this.line += 1;
            this.index += 1;
          } else if (text[this.index] === '*' && text[this.index + 1] === '/') {
            this.index += 2;
            closed = true;
            break;
          } else {
            this.index += 1;
          }
        }
        if (!closed) this.fail('Unterminated block comment', startLine);
        continue;
      }
      break;
    }
  }

  parse() {
    this.skip();
    if (this.index >= this.text.length) this.fail('Unexpected end of input');
    this.locations.set('$', this.line);
    const value = this.parseValue('$', 0);
    this.skip();
    if (this.index < this.text.length) this.fail('Unexpected data after JSON value');
    return value;
  }

  parseValue(path, depth) {
    if (depth > 100) this.fail('Nesting is too deep');
    if (this.index >= this.text.length) this.fail('Unexpected end of input');
    const ch = this.text[this.index];
    if (ch === '{') return this.parseObject(path, depth + 1);
    if (ch === '[') return this.parseArray(path, depth + 1);
    if (ch === '"') return this.parseString();
    if (ch === '-' || (ch >= '0' && ch <= '9')) return this.parseNumber();
    if (this.text.startsWith('true', this.index)) {
      this.index += 4;
      return true;
    }
    if (this.text.startsWith('false', this.index)) {
      this.index += 5;
      return false;
    }
    if (this.text.startsWith('null', this.index)) {
      this.index += 4;
      return null;
    }
    this.fail('Unexpected character');
  }

  parseObject(path, depth) {
    this.index += 1; // {
    this.skip();
    const obj = {};
    if (this.text[this.index] === '}') {
      this.index += 1;
      return obj;
    }
    while (true) {
      this.skip();
      if (this.index >= this.text.length) this.fail('Unexpected end of input');
      if (this.text[this.index] !== '"') this.fail('Expected property name in double quotes');
      const keyLine = this.line;
      const key = this.parseString();
      this.skip();
      if (this.text[this.index] !== ':') this.fail("Expected ':' after property name");
      this.index += 1;
      const childPath = appendKeyPath(path, key);
      this.locations.set(childPath, keyLine);
      this.skip();
      const value = this.parseValue(childPath, depth);
      setOwn(obj, key, value);
      this.skip();
      const sep = this.text[this.index];
      if (sep === ',') {
        this.index += 1;
        this.skip();
        if (this.text[this.index] === '}') this.fail('Trailing comma is not allowed');
        continue;
      }
      if (sep === '}') {
        this.index += 1;
        return obj;
      }
      if (this.index >= this.text.length) this.fail('Unexpected end of input');
      this.fail("Expected ',' or '}' after property value");
    }
  }

  parseArray(path, depth) {
    this.index += 1; // [
    this.skip();
    const arr = [];
    if (this.text[this.index] === ']') {
      this.index += 1;
      return arr;
    }
    let index = 0;
    while (true) {
      this.skip();
      if (this.index >= this.text.length) this.fail('Unexpected end of input');
      const elementPath = appendIndexPath(path, index);
      this.locations.set(elementPath, this.line);
      const value = this.parseValue(elementPath, depth);
      arr.push(value);
      this.skip();
      const sep = this.text[this.index];
      if (sep === ',') {
        this.index += 1;
        this.skip();
        if (this.text[this.index] === ']') this.fail('Trailing comma is not allowed');
        index += 1;
        continue;
      }
      if (sep === ']') {
        this.index += 1;
        return arr;
      }
      if (this.index >= this.text.length) this.fail('Unexpected end of input');
      this.fail("Expected ',' or ']' after array element");
    }
  }

  parseString() {
    const startLine = this.line;
    this.index += 1; // opening quote
    let out = '';
    while (this.index < this.text.length) {
      const ch = this.text[this.index];
      if (ch === '"') {
        this.index += 1;
        return out;
      }
      if (ch === '\\') {
        this.index += 1;
        if (this.index >= this.text.length) break;
        const esc = this.text[this.index];
        if (esc === '"' || esc === '\\' || esc === '/') {
          out += esc;
          this.index += 1;
        } else if (esc === 'b') {
          out += '\b';
          this.index += 1;
        } else if (esc === 'f') {
          out += '\f';
          this.index += 1;
        } else if (esc === 'n') {
          out += '\n';
          this.index += 1;
        } else if (esc === 'r') {
          out += '\r';
          this.index += 1;
        } else if (esc === 't') {
          out += '\t';
          this.index += 1;
        } else if (esc === 'u') {
          const hex = this.text.slice(this.index + 1, this.index + 5);
          if (!/^[0-9A-Fa-f]{4}$/.test(hex)) this.fail('Invalid unicode escape', this.line);
          out += String.fromCharCode(parseInt(hex, 16));
          this.index += 5;
        } else {
          this.fail('Invalid escape sequence', this.line);
        }
        continue;
      }
      const code = ch.charCodeAt(0);
      if (code < 0x20) this.fail('Unescaped control character in string', this.line);
      out += ch;
      this.index += 1;
    }
    this.fail('Unterminated string', startLine);
  }

  parseNumber() {
    const pattern = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
    pattern.lastIndex = this.index;
    const match = pattern.exec(this.text);
    if (!match) this.fail('Invalid number');
    this.index = pattern.lastIndex;
    return Number(match[0]);
  }
}

export function parseMcpConfig(content) {
  let text = String(content ?? '');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const parser = new JsoncParser(text);
  try {
    const value = parser.parse();
    return { ok: true, value, locations: parser.locations, error: null };
  } catch (error) {
    if (error instanceof McpParseError) {
      return {
        ok: false,
        value: null,
        locations: parser.locations,
        error: { line: error.line, message: error.message },
      };
    }
    return {
      ok: false,
      value: null,
      locations: parser.locations,
      error: { line: 1, message: 'Unable to parse JSON configuration' },
    };
  }
}

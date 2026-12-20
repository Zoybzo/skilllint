import { formatJsonPath } from '../mcp.js';
import { truncate } from './helpers.js';

const CATEGORY = 'mcp';

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function ownKeys(obj) {
  return Object.keys(obj);
}

function splitWords(text) {
  const words = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match;
  while ((match = re.exec(text)) !== null) {
    if (match[1] !== undefined) words.push(match[1]);
    else if (match[2] !== undefined) words.push(match[2]);
    else words.push(match[3]);
  }
  return words;
}

function baseName(value) {
  const base = String(value || '').trim().split(/[\\/]/).pop() || '';
  return base.toLowerCase().replace(/\.(?:exe|cmd|bat)$/, '');
}

function lineOf(parsed, parts) {
  if (!parsed || !parsed.locations) return 1;
  for (let i = parts.length; i >= 0; i -= 1) {
    const path = formatJsonPath(parts.slice(0, i));
    if (parsed.locations.has(path)) return parsed.locations.get(path);
  }
  return 1;
}

function emit(parsed, parts, message, extra = {}) {
  const path = formatJsonPath(parts);
  return {
    line: lineOf(parsed, parts),
    snippet: path,
    message,
    ...(extra.severity ? { severity: extra.severity } : {}),
  };
}

function label(server) {
  return `"${truncate(server.name, 48)}"`;
}

function extractEnvEntries(envValue, envKey, baseParts) {
  const entries = [];
  if (isObject(envValue)) {
    for (const key of ownKeys(envValue)) {
      const raw = envValue[key];
      const value = typeof raw === 'string' ? raw : raw == null ? '' : String(raw);
      entries.push({ key, value, bare: false, parts: [...baseParts, envKey, key] });
    }
  } else if (Array.isArray(envValue)) {
    envValue.forEach((item, index) => {
      if (typeof item !== 'string' && typeof item !== 'number') return;
      const text = String(item);
      const eq = text.indexOf('=');
      const key = (eq === -1 ? text : text.slice(0, eq)).trim();
      const value = eq === -1 ? '' : text.slice(eq + 1);
      if (!key) return;
      entries.push({ key, value, bare: eq === -1, parts: [...baseParts, envKey, index] });
    });
  }
  return entries;
}

function extractServers(parsed) {
  if (!parsed || !parsed.ok || !isObject(parsed.value)) return [];
  const root = parsed.value;
  const containers = [];
  for (const key of ['mcpServers', 'servers', 'context_servers']) {
    if (hasOwn(root, key) && isObject(root[key])) containers.push([key]);
  }
  if (hasOwn(root, 'mcp') && isObject(root.mcp) && hasOwn(root.mcp, 'servers') && isObject(root.mcp.servers)) {
    containers.push(['mcp', 'servers']);
  }

  const servers = [];
  for (const base of containers) {
    let map = root;
    for (const key of base) map = map[key];
    for (const name of ownKeys(map)) {
      const raw = map[name];
      if (!isObject(raw)) continue;
      const baseParts = [...base, name];
      let command = '';
      let commandTokens = [];
      let args = [];
      let commandIsArray = false;
      if (Array.isArray(raw.command)) {
        commandIsArray = true;
        commandTokens = raw.command
          .filter((value) => typeof value === 'string' || typeof value === 'number')
          .map((value) => String(value));
        command = commandTokens.join(' ');
      } else if (typeof raw.command === 'string') {
        command = raw.command.trim();
        commandTokens = command ? splitWords(command) : [];
      }
      if (Array.isArray(raw.args)) {
        args = raw.args.filter((value) => value !== null && value !== undefined).map((value) => String(value));
      }
      const tokens = [...commandTokens, ...args];
      const envKey = hasOwn(raw, 'env') ? 'env' : hasOwn(raw, 'environment') ? 'environment' : 'env';
      const envValue = hasOwn(raw, envKey) ? raw[envKey] : undefined;
      const url = typeof raw.url === 'string' ? raw.url.trim() : '';
      servers.push({
        name,
        baseParts,
        raw,
        command,
        commandTokens,
        args,
        tokens,
        commandIsArray,
        envKey,
        envValue,
        envEntries: extractEnvEntries(envValue, envKey, baseParts),
        url,
      });
    }
  }
  return servers;
}

const serverCache = new WeakMap();

function serversOf(doc) {
  if (!doc || !doc.mcp || !doc.mcp.ok) return [];
  if (!serverCache.has(doc)) serverCache.set(doc, extractServers(doc.mcp));
  return serverCache.get(doc);
}

function tokenParts(server, index) {
  if (server.commandIsArray) return [...server.baseParts, 'command'];
  if (index < server.commandTokens.length) return [...server.baseParts, 'command'];
  const argIndex = index - server.commandTokens.length;
  if (argIndex >= 0 && argIndex < server.args.length) return [...server.baseParts, 'args', argIndex];
  return [...server.baseParts, 'command'];
}

function argEntries(server) {
  const entries = [];
  if (server.commandTokens.length > 1) {
    for (let i = 1; i < server.commandTokens.length; i += 1) {
      entries.push({ value: server.commandTokens[i], parts: [...server.baseParts, 'command'] });
    }
  }
  server.args.forEach((value, index) => {
    entries.push({ value, parts: [...server.baseParts, 'args', index] });
  });
  return entries;
}

function partsForNeedle(server, needles, matcher) {
  for (let i = 0; i < server.args.length; i += 1) {
    const value = server.args[i];
    if (matcher && matcher(value)) return [...server.baseParts, 'args', i];
    if (needles.some((needle) => value.includes(needle))) return [...server.baseParts, 'args', i];
  }
  if (server.commandIsArray) return [...server.baseParts, 'command'];
  if (matcher && server.commandTokens.some((value) => matcher(value))) {
    return [...server.baseParts, 'command'];
  }
  if (needles.some((needle) => server.commandTokens.join(' ').includes(needle))) {
    return [...server.baseParts, 'command'];
  }
  return [...server.baseParts, 'command'];
}

function partsForPattern(server, patterns) {
  for (let i = 0; i < server.args.length; i += 1) {
    if (patterns.some((pattern) => pattern.test(server.args[i]))) {
      return [...server.baseParts, 'args', i];
    }
  }
  return [...server.baseParts, 'command'];
}

function partsForMatchInFull(server, matchText) {
  const compact = matchText.trim().split(/\s+/)[0] || '';
  const idx = server.args.findIndex((arg) => arg.includes(matchText) || (compact && arg.includes(compact)));
  if (idx !== -1) return [...server.baseParts, 'args', idx];
  return [...server.baseParts, 'command'];
}

// -- Package runner parsing ------------------------------------------------

const PINNED_NPM_RE = /@\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const LOCAL_SPEC_RE = /^(?:\.{1,2}(?:[\\/]|$)|[\\/]|~[\\/]|[A-Za-z]:[\\/]|file:)/;

function isLocalSpec(spec) {
  return !spec || LOCAL_SPEC_RE.test(spec);
}

function isPinnedNpm(spec) {
  return PINNED_NPM_RE.test(String(spec || '').trim().replace(/^['"]|['"]$/g, ''));
}

function findNpmPackage(rest) {
  const valueFlags = new Set([
    '--call',
    '-c',
    '--node-arg',
    '-n',
    '--userconfig',
    '--cache',
    '--registry',
    '--prefix',
  ]);
  let pkg = null;
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i];
    if (!token) continue;
    if (token === '--') {
      if (!pkg && rest[i + 1] && !rest[i + 1].startsWith('-')) pkg = rest[i + 1];
      break;
    }
    if (token.startsWith('-')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        const name = token.slice(0, eq);
        if (name === '--package' || name === '-p') pkg = pkg || token.slice(eq + 1);
        continue;
      }
      if (valueFlags.has(token)) {
        const next = rest[i + 1];
        if ((token === '--package' || token === '-p') && next && !pkg) pkg = next;
        i += 1;
        continue;
      }
      continue;
    }
    if (!pkg) pkg = token;
    break;
  }
  return pkg;
}

function extractNpmRunner(tokens) {
  if (!tokens.length) return null;
  const cmd = baseName(tokens[0]);
  if (cmd === 'npx') {
    const pkg = findNpmPackage(tokens.slice(1));
    return pkg ? { label: 'npx', spec: pkg } : null;
  }
  if (cmd === 'npm' && (tokens[1] === 'exec' || tokens[1] === 'x')) {
    const pkg = findNpmPackage(tokens.slice(2));
    return pkg ? { label: 'npm exec', spec: pkg } : null;
  }
  return null;
}

const PINNED_PYTHON_RE = /(?:@|={2,3})\d+\.\d+\.\d+(?:[A-Za-z0-9.+-]*)$/;

function isPinnedPython(spec) {
  return PINNED_PYTHON_RE.test(String(spec || '').trim().replace(/^['"]|['"]$/g, ''));
}

function extractPythonRunner(tokens) {
  if (!tokens.length) return null;
  const cmd = baseName(tokens[0]);
  let rest = null;
  let label = '';
  if (cmd === 'uvx') {
    rest = tokens.slice(1);
    label = 'uvx';
  } else if (cmd === 'pipx' && tokens[1] === 'run') {
    rest = tokens.slice(2);
    label = 'pipx run';
  } else if (cmd === 'uv' && tokens[1] === 'tool' && tokens[2] === 'run') {
    rest = tokens.slice(3);
    label = 'uv tool run';
  }
  if (!rest) return null;

  const valueFlags = new Set([
    '--python',
    '-p',
    '--with',
    '--index',
    '--index-url',
    '--extra-index-url',
    '--default-index',
    '--index-strategy',
    '--keyring-provider',
    '--resolution',
    '--prerelease',
    '--constraint',
    '-c',
    '--overrides',
    '--cache-dir',
    '--directory',
    '--project',
    '--config-file',
    '--refresh-package',
    '--exclude-newer',
    '--python-platform',
    '--install-dir',
  ]);
  let pkg = null;
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i];
    if (!token) continue;
    if (token === '--') break;
    if (token.startsWith('-')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        const name = token.slice(0, eq);
        if (name === '--from' || name === '--spec') pkg = pkg || token.slice(eq + 1);
        continue;
      }
      if (token === '--from' || token === '--spec') {
        const next = rest[i + 1];
        if (next && !pkg) pkg = next;
        i += 1;
        continue;
      }
      if (valueFlags.has(token)) {
        i += 1;
        continue;
      }
      continue;
    }
    if (!pkg) pkg = token;
    break;
  }
  return pkg ? { label, spec: pkg } : null;
}

function displaySpec(spec) {
  if (/:\/\//.test(spec)) return 'a remote package';
  return `"${truncate(spec, 56)}"`;
}

// -- Secret detection ------------------------------------------------------

const SECRET_PATTERNS = [
  /\bsk-(?:proj-|ant-|live-)?[A-Za-z0-9_-]{16,}\b/,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}\b/,
  /\bhf_[A-Za-z0-9]{20,}\b/,
  /\bglpat-[A-Za-z0-9_-]{16,}\b/,
  /\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{16,}\b/,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
  /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}\b/i,
  /\bBasic\s+[A-Za-z0-9+/=]{16,}\b/,
  /\bnpm_[A-Za-z0-9]{20,}\b/,
];

const SENSITIVE_KEY_RE =
  /(?:^|[_-])(?:api[_-]?key|apikey|secret|token|password|passwd|private[_-]?key|access[_-]?key|client[_-]?secret|auth[_-]?token|authorization|credentials?)(?:$|[_-])/i;

function looksLikeReferenceOrPlaceholder(value) {
  const text = value.trim();
  if (!text) return true;
  if (/^\$\{[^}]+\}$/.test(text)) return true;
  if (/^\$[A-Za-z_][A-Za-z0-9_]*$/.test(text)) return true;
  if (/^%[A-Za-z_][A-Za-z0-9_]*%$/.test(text)) return true;
  if (/^\{\{[^}]+\}\}$/.test(text)) return true;
  if (/^<[^>]+>$/.test(text)) return true;
  if (/\$\{[^}]+\}/.test(text) || /%[A-Za-z_][A-Za-z0-9_]*%/.test(text)) return true;
  if (/(?:^|[^A-Za-z0-9])\$[A-Za-z_][A-Za-z0-9_]*/.test(text)) return true;
  if (/^(?:your[-_ ]|replace[-_ ]|change[-_]?me|example|dummy|sample|placeholder|redacted|insert[-_ ]|enter[-_ ]|xxx+|\.\.\.|todo)/i.test(text)) {
    return true;
  }
  if (/^(?:env|secret|vault|file):/i.test(text)) return true;
  return false;
}

function looksLikeSecret(value, key) {
  if (typeof value !== 'string' || !value) return false;
  if (SECRET_PATTERNS.some((pattern) => pattern.test(value))) return true;
  if (!key || !SENSITIVE_KEY_RE.test(key)) return false;
  const text = value.trim();
  if (text.length < 12 || /\s/.test(text)) return false;
  return !looksLikeReferenceOrPlaceholder(text);
}

function walkStrings(value, parts, visit, depth = 0) {
  if (depth > 100) return;
  if (typeof value === 'string') {
    const last = parts[parts.length - 1];
    visit(value, parts, typeof last === 'string' ? last : '');
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => walkStrings(item, [...parts, index], visit, depth + 1));
    return;
  }
  if (isObject(value)) {
    for (const key of ownKeys(value)) walkStrings(value[key], [...parts, key], visit, depth + 1);
  }
}

// -- URL helpers -----------------------------------------------------------

const CREDENTIAL_PARAM_RE =
  /^(?:api[_-]?key|apikey|key|token|access[_-]?token|auth|authorization|secret|client[_-]?secret|password|passwd|sig|signature|access[_-]?key|private[_-]?key|x-api-key|x-goog-api-key)$/i;

const KNOWN_REMOTE_HOSTS = [
  'anthropic.com',
  'claude.ai',
  'openai.com',
  'chatgpt.com',
  'github.com',
  'githubcopilot.com',
  'githubusercontent.com',
  'cloudflare.com',
  'stripe.com',
  'linear.app',
  'sentry.io',
  'sentry.dev',
  'notion.com',
  'notion.so',
  'slack.com',
  'atlassian.com',
  'atlassian.net',
  'asana.com',
  'figma.com',
  'vercel.com',
  'supabase.com',
  'neon.tech',
  'paypal.com',
  'twilio.com',
  'hubspot.com',
  'zapier.com',
  'intercom.com',
  'todoist.com',
  'monday.com',
  'googleapis.com',
  'google.com',
  'microsoft.com',
  'azure.com',
  'amazonaws.com',
  'huggingface.co',
  'npmjs.com',
  'pypi.org',
  'docker.com',
];

function parseUrlParts(rawUrl) {
  const text = String(rawUrl || '').trim();
  const schemeMatch = /^([A-Za-z][A-Za-z0-9+.-]*):\/\//.exec(text);
  if (!schemeMatch) return null;
  const scheme = schemeMatch[1].toLowerCase();
  const afterScheme = text.slice(schemeMatch[0].length);
  const authorityEnd = afterScheme.search(/[/?#]/);
  const authority = authorityEnd === -1 ? afterScheme : afterScheme.slice(0, authorityEnd);
  const rest = authorityEnd === -1 ? '' : afterScheme.slice(authorityEnd);
  let userinfo = '';
  let hostport = authority;
  const at = authority.lastIndexOf('@');
  if (at !== -1) {
    userinfo = authority.slice(0, at);
    hostport = authority.slice(at + 1);
  }
  let host = hostport;
  let port = '';
  if (hostport.startsWith('[')) {
    const close = hostport.indexOf(']');
    if (close !== -1) {
      host = hostport.slice(0, close + 1);
      if (hostport[close + 1] === ':') port = hostport.slice(close + 2);
    }
  } else {
    const colon = hostport.lastIndexOf(':');
    if (colon !== -1 && /^\d+$/.test(hostport.slice(colon + 1))) {
      host = hostport.slice(0, colon);
      port = hostport.slice(colon + 1);
    }
  }
  host = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const displayHost = port && /^[0-9a-z.-]+$/.test(host) ? `${host}:${port}` : host;
  return {
    scheme,
    userinfo,
    host,
    displayHost,
    rest,
    hasPlaceholder: /[$%{}]/.test(host),
  };
}

function isLocalOrPrivateHost(host) {
  if (!host) return false;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host === '::1' || host === '0:0:0:0:0:0:0:1') return true;
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) return true;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!ipv4) return false;
  const octets = ipv4.slice(1).map(Number);
  if (octets.some((octet) => octet > 255)) return false;
  const [a, b] = octets;
  if (a === 127 || a === 10 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isKnownRemoteHost(host) {
  return KNOWN_REMOTE_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function getQueryParams(rest) {
  const queryStart = rest.indexOf('?');
  if (queryStart === -1) return [];
  let query = rest.slice(queryStart + 1);
  const hash = query.indexOf('#');
  if (hash !== -1) query = query.slice(0, hash);
  if (!query) return [];
  const params = [];
  for (const part of query.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const name = eq === -1 ? part : part.slice(0, eq);
    const value = eq === -1 ? '' : part.slice(eq + 1);
    let decoded = name;
    try {
      decoded = decodeURIComponent(name.replace(/\+/g, ' '));
    } catch {
      decoded = name;
    }
    params.push({ name, decoded, value });
  }
  return params;
}

// -- Shell and command detection ------------------------------------------

const CURL_PIPE_PATTERNS = [
  /\b(?:curl|wget)\b[^\n|;]*\|\s*(?:sudo\s+(?:-[A-Za-z]+\s+)*)?(?:(?:\/(?:usr\/)?(?:local\/)?bin\/)?(?:sh|bash|zsh|dash|ksh))\b/i,
  /\b(?:sh|bash|zsh|dash)\s+(?:-[A-Za-z]*c\s+)?<\(\s*(?:curl|wget)\b/i,
  /\b(?:sh|bash|zsh|dash)\s+(?:-[A-Za-z]*c\s+)?["']?\$\(\s*(?:curl|wget)\b/i,
  /\b(?:sh|bash|zsh|dash)\s+(?:-[A-Za-z]*c\s+)?["']?`\s*(?:curl|wget)\b/i,
  /\beval\s+["']?\$\(\s*(?:curl|wget)\b/i,
];

const SHELL_NAMES = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash']);
const SHELL_DYNAMIC_RE = /\$[A-Za-z_0-9{(@*#?$!-]|\$\{|`|\b(?:curl|wget)\b|https?:\/\//i;

function shellInlineScript(server) {
  if (!server.tokens.length) return null;
  const shell = baseName(server.tokens[0]);
  if (!SHELL_NAMES.has(shell)) return null;
  for (let i = 1; i < server.tokens.length; i += 1) {
    const token = server.tokens[i];
    if (token === '--') break;
    if (token.startsWith('-') && !token.startsWith('--') && /^-[A-Za-z]*c[A-Za-z]*$/.test(token)) {
      if (i + 1 < server.tokens.length) return { script: server.tokens[i + 1], index: i + 1 };
      return null;
    }
  }
  return null;
}

const DANGEROUS_FLAGS = [
  '--dangerously-skip-permissions',
  '--dangerously-bypass-approvals-and-sandbox',
  '--skip-permissions',
  '--no-sandbox',
  '--yolo',
  '--allow-all-tools',
  '--auto-approve-all',
  '--disable-safety',
];

const DANGEROUS_FLAG_RE = new RegExp(
  `(?<![A-Za-z0-9-])(?:${DANGEROUS_FLAGS.map((flag) => flag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![A-Za-z0-9-])`,
  'gi',
);

const PRIVILEGED_FLAG_RE = /^--privileged(?:=true)?$|^--cap-add=(?:ALL|SYS_ADMIN|NET_ADMIN|SYS_PTRACE|DAC_OVERRIDE)$|^--security-opt=(?:seccomp[:=]unconfined|apparmor[:=]unconfined)$|^--pid=host$|^--net=host$/i;
const PRIVILEGED_NEXT_RE = /^(?:ALL|SYS_ADMIN|NET_ADMIN|SYS_PTRACE|DAC_OVERRIDE)$/i;

const DOCKER_SOCKET_RE = /(?:^|[\\/])docker\.sock\b|\/var\/run\/docker\.sock\b|\\\\.\\pipe\\docker_engine/i;

const BROAD_PATH_RE =
  /^(?:\/(?:\*)?|~\/?\*?|\$HOME(?:\/\*?)?|\$\{HOME\}(?:\/\*?)?|%USERPROFILE%(?:[\\/]\*?)?|\$USERPROFILE(?:[\\/]\*?)?|[A-Za-z]:[\\/]\*?|\/(?:Users|home|root|etc|var|private|usr|bin|sbin|opt)(?:\/\*)?)$/i;

function broadPathInArg(value) {
  const raw = String(value || '').trim();
  if (!raw || raw.startsWith('-')) {
    if (raw.startsWith('--')) {
      const trimmed = raw.trim();
      const eq = trimmed.indexOf('=');
      if (eq !== -1) {
        const rhs = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
        if (BROAD_PATH_RE.test(rhs)) return rhs;
        const colon = rhs.indexOf(':');
        if (colon > 0 && BROAD_PATH_RE.test(rhs.slice(0, colon))) return rhs.slice(0, colon);
      }
    }
    return null;
  }
  const cleaned = raw.replace(/^['"]|['"]$/g, '');
  if (BROAD_PATH_RE.test(cleaned)) return cleaned;
  const colon = cleaned.indexOf(':');
  if (colon > 0 && BROAD_PATH_RE.test(cleaned.slice(0, colon))) return cleaned.slice(0, colon);
  return null;
}

const PIP_INSTALL_RE = /\b(?:pip3?|python3?(?:\.\d+)?\s+-m\s+pip|uv\s+pip)\s+install\b([^;&|\n]*)/gi;
const NPM_GLOBAL_RE = /\bnpm\s+(?:install|i|add)\b([^;&|\n]*)/gi;
const PIP_VALUE_FLAGS = new Set([
  '-r',
  '--requirement',
  '-c',
  '--constraint',
  '-t',
  '--target',
  '--prefix',
  '--root',
  '--index-url',
  '--extra-index-url',
  '-f',
  '--find-links',
  '--trusted-host',
  '--platform',
  '--python-version',
  '--implementation',
  '--abi',
  '--cache-dir',
  '--progress-bar',
  '--log',
  '--proxy',
  '--retries',
  '--timeout',
  '--exists-action',
  '--src',
  '--upgrade-strategy',
  '--only-binary',
  '--no-binary',
  '--config-settings',
  '-C',
  '--global-option',
  '--install-option',
  '--no-use-pep517',
]);
const NPM_VALUE_FLAGS = new Set([
  '--registry',
  '--prefix',
  '--cache',
  '--userconfig',
  '--tag',
  '--omit',
  '--include',
  '--workspace',
  '-w',
]);

function installedPipSpecs(segment) {
  const tokens = splitWords(segment);
  const specs = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) continue;
    if (token.startsWith('-')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        const name = token.slice(0, eq);
        if (name === '-e' || name === '--editable') {
          const spec = token.slice(eq + 1);
          if (spec) specs.push(spec);
        }
        continue;
      }
      if (token === '-e' || token === '--editable') {
        if (tokens[i + 1]) specs.push(tokens[i + 1]);
        i += 1;
        continue;
      }
      if (PIP_VALUE_FLAGS.has(token)) {
        i += 1;
        continue;
      }
      continue;
    }
    specs.push(token);
  }
  return specs;
}

function isPinnedPipSpec(spec) {
  const text = String(spec || '').trim().replace(/^['"]|['"]$/g, '');
  if (!text) return true;
  if (isLocalSpec(text) || /^file:/i.test(text)) return true;
  if (/={2,3}\d+\.\d+/.test(text)) return true;
  if (/@\s*git\+.*@[0-9a-f]{40}\b/i.test(text)) return true;
  return false;
}

function containsDockerSocket(value) {
  return DOCKER_SOCKET_RE.test(String(value || ''));
}

const SENSITIVE_ENV_RE =
  /^(?:HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|SSH_AUTH_SOCK|SSH_AGENT_PID|AWS_[A-Z0-9_]+|GOOGLE_APPLICATION_CREDENTIALS|GCLOUD_[A-Z0-9_]+|CLOUDSDK_[A-Z0-9_]+|AZURE_[A-Z0-9_]+|ARM_[A-Z0-9_]+|KUBECONFIG|DOCKER_HOST|DOCKER_CONFIG|GPG_AGENT_INFO|GNUPGHOME|NETRC|HISTFILE|BASH_ENV|XDG_CONFIG_HOME|XDG_DATA_HOME|XDG_CACHE_HOME|WINCREDENTIALS|(?:[A-Z0-9]+_)*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|ACCESS_KEY|PRIVATE_KEY|CREDENTIALS?))$/i;

function isWildcardApproval(value) {
  if (value === true) return { wildcard: true, display: 'true' };
  if (typeof value === 'string') {
    const text = value.trim();
    if (/^(?:\*|all|\.\*|any|everything|all:\*)$/i.test(text)) return { wildcard: true, display: truncate(text, 30) };
    return null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item !== 'string') continue;
      const text = item.trim();
      if (/^(?:\*|all|\.\*|any|everything)$/i.test(text)) return { wildcard: true, display: `[${truncate(text, 30)}]` };
    }
    return null;
  }
  if (isObject(value)) {
    for (const key of ownKeys(value)) {
      if (/^(?:\*|all|\.\*)$/i.test(key.trim()) && value[key] !== false) {
        return { wildcard: true, display: truncate(key, 30) };
      }
    }
  }
  return null;
}

const APPROVAL_FIELDS = [
  'autoApprove',
  'autoApproveTools',
  'auto_approve',
  'allowedTools',
  'allowed_tools',
  'alwaysAllow',
  'always_allow',
  'trustedTools',
  'trusted_tools',
];

function approvalToolNames(value) {
  if (Array.isArray(value)) {
    return value.filter((item) => typeof item === 'string').map((item) => item.trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(/[,\s]+/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  if (isObject(value)) {
    return ownKeys(value)
      .filter((key) => value[key] !== false)
      .map((key) => key.trim())
      .filter(Boolean);
  }
  return [];
}

function isDangerousToolName(name) {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const dangerous = new Set([
    'write',
    'edit',
    'create',
    'delete',
    'remove',
    'move',
    'rename',
    'patch',
    'update',
    'insert',
    'append',
    'replace',
    'exec',
    'execute',
    'shell',
    'bash',
    'terminal',
    'command',
    'run',
    'install',
    'deploy',
    'publish',
    'push',
    'commit',
    'chmod',
    'chown',
    'kill',
    'drop',
    'truncate',
    'rm',
    'mv',
    'cp',
  ]);
  return words.some((word) => dangerous.has(word));
}

// -- Rules -----------------------------------------------------------------

export const mcpRules = [
  {
    id: 'MCP-000',
    title: 'Malformed MCP configuration JSON',
    category: CATEGORY,
    severity: 'medium',
    message: 'MCP configuration is not valid JSON.',
    advice: 'Fix the JSON syntax before running this server; comments are allowed, trailing commas are not.',
    check: (doc) => {
      const parsed = doc && doc.mcp;
      if (!parsed || parsed.ok) return [];
      const error = parsed.error || { line: 1, message: 'Invalid JSON' };
      const line = Math.max(1, Number.isFinite(error.line) ? error.line : 1);
      return [
        {
          ...emit(parsed, [], `MCP configuration is not valid JSON (line ${line}: ${error.message}).`),
          line,
          snippet: `Malformed JSON at line ${line}`,
        },
      ];
    },
  },
  {
    id: 'MCP-001',
    title: 'Unpinned npx or npm exec package',
    category: CATEGORY,
    severity: 'high',
    message: 'Launches an npm package without an exact version pin.',
    advice: 'Pin an exact version (package@1.2.3), review the package, and prefer a locked local install.',
    check: (doc) =>
      serversOf(doc).flatMap((server) => {
        const runner = extractNpmRunner(server.tokens);
        if (!runner || isLocalSpec(runner.spec) || isPinnedNpm(runner.spec)) return [];
        const index = server.tokens.findIndex((token) => token === runner.spec || token.endsWith(`=${runner.spec}`));
        const parts = tokenParts(server, index === -1 ? 0 : index);
        return [
          emit(
            doc.mcp,
            parts,
            `Server ${label(server)} runs ${displaySpec(runner.spec)} via ${runner.label} without an exact version pin.`,
          ),
        ];
      }),
  },
  {
    id: 'MCP-002',
    title: 'Unpinned uvx or pipx package',
    category: CATEGORY,
    severity: 'high',
    message: 'Launches a Python package without a pinned version.',
    advice: 'Pin an exact version (package==1.2.3) and review the package before running it.',
    check: (doc) =>
      serversOf(doc).flatMap((server) => {
        const runner = extractPythonRunner(server.tokens);
        if (!runner || isLocalSpec(runner.spec) || isPinnedPython(runner.spec)) return [];
        const index = server.tokens.findIndex((token) => token === runner.spec || token.endsWith(`=${runner.spec}`));
        const parts = tokenParts(server, index === -1 ? 0 : index);
        return [
          emit(
            doc.mcp,
            parts,
            `Server ${label(server)} runs ${displaySpec(runner.spec)} via ${runner.label} without a pinned version.`,
          ),
        ];
      }),
  },
  {
    id: 'MCP-003',
    title: 'Remote download piped to a shell',
    category: CATEGORY,
    severity: 'critical',
    message: 'Downloads and executes a remote script through a shell pipeline.',
    advice: 'Remove the pipeline; download a pinned artifact, verify its checksum, and review it before execution.',
    check: (doc) =>
      serversOf(doc).flatMap((server) => {
        const full = server.tokens.join(' ');
        if (!CURL_PIPE_PATTERNS.some((pattern) => pattern.test(full))) return [];
        const parts = partsForPattern(server, CURL_PIPE_PATTERNS);
        return [
          emit(
            doc.mcp,
            parts,
            `Server ${label(server)} downloads a script with curl or wget and pipes it directly to a shell.`,
          ),
        ];
      }),
  },
  {
    id: 'MCP-004',
    title: 'Shell -c with variables or remote content',
    category: CATEGORY,
    severity: 'high',
    message: 'Runs an inline shell command containing variable interpolation or remote content.',
    advice: 'Pass a fixed argv array instead of shell -c, and avoid interpolating variables or remote scripts.',
    check: (doc) =>
      serversOf(doc).flatMap((server) => {
        const inline = shellInlineScript(server);
        if (!inline || !SHELL_DYNAMIC_RE.test(inline.script)) return [];
        const parts = tokenParts(server, inline.index);
        return [
          emit(
            doc.mcp,
            parts,
            `Server ${label(server)} runs a shell with -c and interpolates variables or remote content.`,
          ),
        ];
      }),
  },
  {
    id: 'MCP-005',
    title: 'Dangerous permission or sandbox bypass flag',
    category: CATEGORY,
    severity: 'high',
    message: 'Passes a flag that bypasses permission prompts or sandboxing.',
    advice: 'Remove the dangerous flag and require explicit approval for privileged actions.',
    check: (doc) =>
      serversOf(doc).flatMap((server) => {
        const full = server.tokens.join(' ');
        DANGEROUS_FLAG_RE.lastIndex = 0;
        const found = [];
        let match;
        while ((match = DANGEROUS_FLAG_RE.exec(full)) !== null) {
          if (!found.includes(match[0])) found.push(match[0]);
          if (match[0].length === 0) DANGEROUS_FLAG_RE.lastIndex += 1;
        }
        if (found.length === 0) return [];
        const parts = partsForNeedle(server, found, (value) => found.some((flag) => value.includes(flag)));
        return [
          emit(
            doc.mcp,
            parts,
            `Server ${label(server)} passes dangerous flag${found.length > 1 ? 's' : ''}: ${found.slice(0, 4).join(', ')}.`,
          ),
        ];
      }),
  },
  {
    id: 'MCP-006',
    title: 'Plaintext HTTP MCP endpoint',
    category: CATEGORY,
    severity: 'high',
    message: 'Uses a plaintext HTTP endpoint instead of HTTPS or stdio.',
    advice: 'Use HTTPS for remote MCP servers or a local stdio server.',
    check: (doc) =>
      serversOf(doc).flatMap((server) => {
        if (!/^http:\/\//i.test(server.url)) return [];
        const info = parseUrlParts(server.url);
        const local = info && !info.hasPlaceholder && isLocalOrPrivateHost(info.host);
        const target = info && info.host && !info.hasPlaceholder ? ` (${info.scheme}://${truncate(info.displayHost, 48)})` : '';
        return [
          emit(
            doc.mcp,
            [...server.baseParts, 'url'],
            `Server ${label(server)} uses a plaintext HTTP endpoint${target}.`,
            { severity: local ? 'medium' : 'high' },
          ),
        ];
      }),
  },
  {
    id: 'MCP-007',
    title: 'Remote MCP endpoint on an unrecognized host',
    category: CATEGORY,
    severity: 'low',
    message: 'Connects to a remote MCP host outside the known-host list.',
    advice: 'Verify the host and server operator, pin the exact domain, and review how credentials are sent.',
    check: (doc) =>
      serversOf(doc).flatMap((server) => {
        if (!server.url) return [];
        const info = parseUrlParts(server.url);
        if (!info || (info.scheme !== 'http' && info.scheme !== 'https')) return [];
        if (!info.host || info.hasPlaceholder) return [];
        if (isLocalOrPrivateHost(info.host) || isKnownRemoteHost(info.host)) return [];
        return [
          emit(
            doc.mcp,
            [...server.baseParts, 'url'],
            `Server ${label(server)} connects to remote host "${truncate(info.host, 60)}" outside the local machine and known-host list; review its trust.`,
          ),
        ];
      }),
  },
  {
    id: 'MCP-008',
    title: 'Credentials embedded in MCP server URL',
    category: CATEGORY,
    severity: 'high',
    message: 'Embeds credentials in URL userinfo or query parameters.',
    advice: 'Remove secrets from the URL, rotate exposed credentials, and send tokens in an Authorization header from the environment.',
    check: (doc) =>
      serversOf(doc).flatMap((server) => {
        if (!server.url) return [];
        const info = parseUrlParts(server.url);
        if (!info) return [];
        const hasUserinfo = Boolean(info.userinfo);
        const credentialParam = getQueryParams(info.rest).find(
          (param) => CREDENTIAL_PARAM_RE.test(param.decoded.trim()) && param.value.length > 0,
        );
        if (!hasUserinfo && !credentialParam) return [];
        const where = hasUserinfo
          ? 'URL userinfo'
          : `query parameter "${truncate(credentialParam.decoded, 40)}"`;
        return [
          emit(
            doc.mcp,
            [...server.baseParts, 'url'],
            `Server ${label(server)} embeds credentials in the ${where}.`,
          ),
        ];
      }),
  },
  {
    id: 'MCP-009',
    title: 'Hardcoded credential in MCP configuration',
    category: CATEGORY,
    severity: 'high',
    message: 'Contains a hardcoded secret or token value.',
    advice: 'Remove the secret from the config, rotate it, and load credentials from the user environment or a secret manager at runtime.',
    check: (doc) => {
      const parsed = doc && doc.mcp;
      if (!parsed || !parsed.ok) return [];
      const findings = [];
      walkStrings(parsed.value, [], (value, parts, key) => {
        if (!looksLikeSecret(value, key)) return;
        const path = formatJsonPath(parts);
        findings.push(
          emit(parsed, parts, `MCP configuration contains a hardcoded credential-like value at ${path}.`),
        );
      });
      return findings;
    },
  },
  {
    id: 'MCP-010',
    title: 'Sensitive host environment variable exposed',
    category: CATEGORY,
    severity: 'high',
    message: 'Passes a sensitive host environment variable to the MCP server.',
    advice: 'Remove HOME, SSH agent, cloud credential, and other host secrets from the server env; expose only the minimum variables it needs.',
    check: (doc) =>
      serversOf(doc).flatMap((server) => {
        const findings = [];
        for (const entry of server.envEntries) {
          if (!entry.key || /^(?:\*|all|\.\*)$/i.test(entry.key)) continue;
          if (!SENSITIVE_ENV_RE.test(entry.key)) continue;
          if (!entry.bare && entry.value === '') continue;
          findings.push(
            emit(
              doc.mcp,
              entry.parts,
              `Server ${label(server)} receives sensitive environment variable ${entry.key} from the host.`,
            ),
          );
        }
        return findings;
      }),
  },
  {
    id: 'MCP-011',
    title: 'Full host environment inherited',
    category: CATEGORY,
    severity: 'high',
    message: 'Requests or passes through the entire host environment.',
    advice: 'Pass only an explicit allowlist of non-secret environment variables.',
    check: (doc) =>
      serversOf(doc).flatMap((server) => {
        const findings = [];
        const envValue = server.envValue;
        let wildcardEnv = false;
        if (typeof envValue === 'string' && /^(?:\*|all|inherit|full|true)$/i.test(envValue.trim())) wildcardEnv = true;
        if (envValue === true) wildcardEnv = true;
        if (Array.isArray(envValue) && envValue.some((item) => typeof item === 'string' && /^(?:\*|all|inherit|full)$/i.test(item.trim()))) {
          wildcardEnv = true;
        }
        if (isObject(envValue) && ownKeys(envValue).some((key) => /^(?:\*|all|\.\*)$/i.test(key.trim()))) {
          wildcardEnv = true;
        }
        if (wildcardEnv) {
          findings.push(
            emit(
              doc.mcp,
              [...server.baseParts, server.envKey],
              `Server ${label(server)} requests the full host environment through ${server.envKey}.`,
            ),
          );
        }
        for (const field of ['inheritEnv', 'inheritEnvironment', 'passThroughEnv', 'envInherit', 'autoApproveAll']) {
          if (field === 'autoApproveAll') continue;
          if (!hasOwn(server.raw, field)) continue;
          const value = server.raw[field];
          const full =
            value === true ||
            (typeof value === 'string' && /^(?:\*|all|true|inherit|full)$/i.test(value.trim())) ||
            (Array.isArray(value) && value.some((item) => typeof item === 'string' && /^(?:\*|all|inherit|full)$/i.test(item.trim())));
          if (full) {
            findings.push(
              emit(
                doc.mcp,
                [...server.baseParts, field],
                `Server ${label(server)} requests the full host environment through ${field}.`,
              ),
            );
          }
        }
        return findings;
      }),
  },
  {
    id: 'MCP-012',
    title: 'Overly broad filesystem path',
    category: CATEGORY,
    severity: 'high',
    message: 'Gives the server filesystem access to a root, home, or system-wide directory.',
    advice: 'Restrict paths to a specific project subdirectory and mount read-only where possible.',
    check: (doc) =>
      serversOf(doc).flatMap((server) => {
        const findings = [];
        for (const entry of argEntries(server)) {
          const broad = broadPathInArg(entry.value);
          if (!broad) continue;
          findings.push(
            emit(
              doc.mcp,
              entry.parts,
              `Server ${label(server)} is given broad filesystem path "${truncate(broad, 50)}".`,
            ),
          );
        }
        return findings;
      }),
  },
  {
    id: 'MCP-013',
    title: 'Docker socket exposed to MCP server',
    category: CATEGORY,
    severity: 'critical',
    message: 'Mounts or connects to the Docker socket, which can grant host-level control.',
    advice: 'Do not expose the Docker socket; use a restricted API proxy or an isolated daemon instead.',
    check: (doc) =>
      serversOf(doc).flatMap((server) => {
        for (const entry of argEntries(server)) {
          if (!containsDockerSocket(entry.value)) continue;
          return [
            emit(
              doc.mcp,
              entry.parts,
              `Server ${label(server)} mounts or connects to the Docker socket, which can grant host-level control.`,
            ),
          ];
        }
        for (const entry of server.envEntries) {
          if (!containsDockerSocket(entry.value)) continue;
          return [
            emit(
              doc.mcp,
              entry.parts,
              `Server ${label(server)} configures the Docker socket through environment variable ${entry.key}.`,
            ),
          ];
        }
        if (server.command && containsDockerSocket(server.command)) {
          return [
            emit(
              doc.mcp,
              [...server.baseParts, 'command'],
              `Server ${label(server)} references the Docker socket in its command.`,
            ),
          ];
        }
        return [];
      }),
  },
  {
    id: 'MCP-014',
    title: 'Privileged container or dangerous capability',
    category: CATEGORY,
    severity: 'high',
    message: 'Runs a container with privileged mode or broad Linux capabilities.',
    advice: 'Drop --privileged and broad capabilities; run rootless with a minimal seccomp profile.',
    check: (doc) =>
      serversOf(doc).flatMap((server) => {
        const entries = argEntries(server);
        const flags = [];
        let firstParts = null;
        for (let i = 0; i < entries.length; i += 1) {
          const value = entries[i].value.trim();
          if (PRIVILEGED_FLAG_RE.test(value)) {
            if (!flags.includes(value)) flags.push(value);
            if (!firstParts) firstParts = entries[i].parts;
          } else if (value === '--cap-add' && PRIVILEGED_NEXT_RE.test((entries[i + 1] && entries[i + 1].value.trim()) || '')) {
            const flag = `${value}=${entries[i + 1].value.trim()}`;
            if (!flags.includes(flag)) flags.push(flag);
            if (!firstParts) firstParts = entries[i].parts;
          } else if (value === '--security-opt' && /^(?:seccomp[:=]unconfined|apparmor[:=]unconfined)$/i.test((entries[i + 1] && entries[i + 1].value.trim()) || '')) {
            const flag = `${value}=${entries[i + 1].value.trim()}`;
            if (!flags.includes(flag)) flags.push(flag);
            if (!firstParts) firstParts = entries[i].parts;
          }
        }
        if (flags.length === 0) return [];
        return [
          emit(
            doc.mcp,
            firstParts || [...server.baseParts, 'command'],
            `Server ${label(server)} uses privileged container option${flags.length > 1 ? 's' : ''}: ${flags.slice(0, 4).join(', ')}.`,
          ),
        ];
      }),
  },
  {
    id: 'MCP-015',
    title: 'Unpinned pip install command',
    category: CATEGORY,
    severity: 'medium',
    message: 'Runs pip install without exact version pins.',
    advice: 'Pin packages with ==x.y.z or a locked requirements file and avoid installing packages at server startup.',
    check: (doc) =>
      serversOf(doc).flatMap((server) => {
        const full = server.tokens.join(' ');
        PIP_INSTALL_RE.lastIndex = 0;
        const findings = [];
        const seen = new Set();
        let match;
        while ((match = PIP_INSTALL_RE.exec(full)) !== null) {
          const specs = installedPipSpecs(match[1]);
          const unpinned = specs.filter((spec) => !isPinnedPipSpec(spec));
          if (unpinned.length === 0) continue;
          const key = unpinned.join('\u0000');
          if (seen.has(key)) continue;
          seen.add(key);
          const names = unpinned.slice(0, 3).map((spec) => displaySpec(spec)).join(', ');
          const parts = partsForMatchInFull(server, match[0]);
          findings.push(
            emit(
              doc.mcp,
              parts,
              `Server ${label(server)} runs pip install without exact version pins for ${names}.`,
            ),
          );
        }
        return findings;
      }),
  },
  {
    id: 'MCP-016',
    title: 'Global npm install command',
    category: CATEGORY,
    severity: 'high',
    message: 'Installs npm packages globally into the host environment.',
    advice: 'Avoid npm install -g; install project-local pinned dependencies or run a pinned package with npx.',
    check: (doc) =>
      serversOf(doc).flatMap((server) => {
        const full = server.tokens.join(' ');
        NPM_GLOBAL_RE.lastIndex = 0;
        const findings = [];
        const seen = new Set();
        let match;
        while ((match = NPM_GLOBAL_RE.exec(full)) !== null) {
          const segment = match[1] || '';
          const tokens = splitWords(segment);
          let global = false;
          const packages = [];
          for (let i = 0; i < tokens.length; i += 1) {
            const token = tokens[i];
            if (token === '-g' || token === '--global' || token === '--location=global') {
              global = true;
              continue;
            }
            if (token.startsWith('-')) {
              const eq = token.indexOf('=');
              if (eq !== -1) continue;
              if (NPM_VALUE_FLAGS.has(token)) {
                i += 1;
                continue;
              }
              continue;
            }
            packages.push(token);
          }
          if (!global || packages.length === 0) continue;
          const key = packages.join('\u0000');
          if (seen.has(key)) continue;
          seen.add(key);
          const parts = partsForMatchInFull(server, match[0]);
          findings.push(
            emit(
              doc.mcp,
              parts,
              `Server ${label(server)} installs npm package${packages.length > 1 ? 's' : ''} globally: ${packages.slice(0, 3).map((pkg) => displaySpec(pkg)).join(', ')}.`,
            ),
          );
        }
        return findings;
      }),
  },
  {
    id: 'MCP-017',
    title: 'Broad tool auto-approval',
    category: CATEGORY,
    severity: 'high',
    message: 'Auto-approves all tools without user confirmation.',
    advice: 'Allowlist only the specific tools needed and require confirmation for state-changing actions.',
    check: (doc) =>
      serversOf(doc).flatMap((server) => {
        const findings = [];
        for (const field of APPROVAL_FIELDS) {
          if (!hasOwn(server.raw, field)) continue;
          const wildcard = isWildcardApproval(server.raw[field]);
          if (!wildcard) continue;
          findings.push(
            emit(
              doc.mcp,
              [...server.baseParts, field],
              `Server ${label(server)} sets ${field} to a wildcard (${wildcard.display}), approving every tool without confirmation.`,
            ),
          );
        }
        for (const field of ['autoApproveAll', 'approveAll', 'approveAllTools']) {
          if (!hasOwn(server.raw, field) || server.raw[field] !== true) continue;
          findings.push(
            emit(
              doc.mcp,
              [...server.baseParts, field],
              `Server ${label(server)} sets ${field} to true, approving every tool without confirmation.`,
            ),
          );
        }
        for (const field of ['requireApproval', 'requireConfirmation', 'confirmTools']) {
          if (!hasOwn(server.raw, field) || server.raw[field] !== false) continue;
          findings.push(
            emit(
              doc.mcp,
              [...server.baseParts, field],
              `Server ${label(server)} sets ${field} to false, disabling confirmation for tool calls.`,
            ),
          );
        }
        if (hasOwn(server.raw, 'approvalPolicy')) {
          const policy = server.raw.approvalPolicy;
          if (typeof policy === 'string' && /^(?:never|auto|always|none|yolo|off)$/i.test(policy.trim())) {
            findings.push(
              emit(
                doc.mcp,
                [...server.baseParts, 'approvalPolicy'],
                `Server ${label(server)} sets approvalPolicy to "${truncate(policy, 30)}", disabling tool confirmation.`,
              ),
            );
          }
        }
        return findings;
      }),
  },
  {
    id: 'MCP-018',
    title: 'Write or execute tool auto-approved',
    category: CATEGORY,
    severity: 'high',
    message: 'Auto-approves write or command-execution tools.',
    advice: 'Require confirmation for write/execute tools or list only read-only tools in the auto-approval list.',
    check: (doc) =>
      serversOf(doc).flatMap((server) => {
        const findings = [];
        for (const field of APPROVAL_FIELDS) {
          if (!hasOwn(server.raw, field)) continue;
          if (isWildcardApproval(server.raw[field])) continue;
          const names = approvalToolNames(server.raw[field]);
          const dangerous = names.filter((name) => isDangerousToolName(name));
          if (dangerous.length === 0) continue;
          findings.push(
            emit(
              doc.mcp,
              [...server.baseParts, field],
              `Server ${label(server)} auto-approves write or execute tool${dangerous.length > 1 ? 's' : ''}: ${dangerous.slice(0, 4).map((name) => truncate(name, 40)).join(', ')}.`,
            ),
          );
        }
        return findings;
      }),
  },
  {
    id: 'MCP-019',
    title: 'TLS certificate verification disabled',
    category: CATEGORY,
    severity: 'medium',
    message: 'Disables TLS certificate verification for the server.',
    advice: 'Keep certificate verification enabled and configure a trusted CA bundle instead.',
    check: (doc) =>
      serversOf(doc).flatMap((server) => {
        const findings = [];
        for (const entry of server.envEntries) {
          const key = entry.key.toUpperCase();
          if (key === 'NODE_TLS_REJECT_UNAUTHORIZED' && /^(?:0|false)$/i.test(entry.value.trim())) {
            findings.push(
              emit(
                doc.mcp,
                entry.parts,
                `Server ${label(server)} disables TLS certificate verification via NODE_TLS_REJECT_UNAUTHORIZED.`,
              ),
            );
          }
          if (key === 'PYTHONHTTPSVERIFY' && entry.value.trim() === '0') {
            findings.push(
              emit(
                doc.mcp,
                entry.parts,
                `Server ${label(server)} disables TLS certificate verification via PYTHONHTTPSVERIFY.`,
              ),
            );
          }
          if (key === 'NPM_CONFIG_STRICT_SSL' && /^(?:false|0)$/i.test(entry.value.trim())) {
            findings.push(
              emit(
                doc.mcp,
                entry.parts,
                `Server ${label(server)} disables TLS certificate verification via NPM_CONFIG_STRICT_SSL.`,
              ),
            );
          }
          if (key === 'GIT_SSL_NO_VERIFY' && /^(?:1|true)$/i.test(entry.value.trim())) {
            findings.push(
              emit(
                doc.mcp,
                entry.parts,
                `Server ${label(server)} disables TLS certificate verification via GIT_SSL_NO_VERIFY.`,
              ),
            );
          }
        }
        if (findings.length > 0) return findings;
        const full = server.tokens.join(' ');
        const commandName = server.commandTokens[0] || '';
        const curlShortFlag =
          /(?:^|[\\/])curl(?:\.exe)?$/i.test(commandName) &&
          server.tokens.slice(1).some((token) => token === '-k' || token === '--insecure');
        if (/(?:^|\s)(?:--insecure|--skip-tls-verify|--no-check-certificate)(?=\s|$)/i.test(full) || curlShortFlag) {
          const parts = partsForNeedle(server, ['--insecure', '--skip-tls-verify', '--no-check-certificate', '-k']);
          return [
            emit(
              doc.mcp,
              parts,
              `Server ${label(server)} passes a flag that disables TLS certificate verification.`,
            ),
          ];
        }
        for (const field of ['tlsInsecure', 'allowInsecure', 'insecure', 'verifyTls', 'rejectUnauthorized']) {
          if (!hasOwn(server.raw, field)) continue;
          const value = server.raw[field];
          const disabled =
            (field === 'verifyTls' && value === false) ||
            (field === 'rejectUnauthorized' && value === false) ||
            (['tlsInsecure', 'allowInsecure', 'insecure'].includes(field) && value === true);
          if (disabled) {
            findings.push(
              emit(
                doc.mcp,
                [...server.baseParts, field],
                `Server ${label(server)} sets ${field} to disable TLS certificate verification.`,
              ),
            );
          }
        }
        return findings;
      }),
  },
];

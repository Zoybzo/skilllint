import { scanLines } from './helpers.js';

const CATEGORY = 'external-script';

const PIPE_TO_SHELL_RE = [
  /\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:env\s+)?(?:sh|bash|zsh|dash|ksh|fish|python[0-9.]*|perl|node|ruby)\b/i,
  /\b(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b[^\n|]*\|\s*(?:iex|Invoke-Expression)\b/i,
];

const EVAL_PROCESS_SUBST_RE = [
  /\beval\s+["']?\$\(\s*(?:curl|wget|iwr|irm|fetch)\b/i,
  /\b(?:source|\.)\s+<\(\s*(?:curl|wget)\b/i,
  /\b(?:bash|sh|zsh)\s+<\(\s*(?:curl|wget)\b/i,
];

const REMOTE_DOWNLOAD_EXEC_RE = [
  /\b(?:download|fetch)\b[^\n]{0,60}\b(?:from|at|using)\b[^\n]{0,40}https?:\/\/[^\n]{0,80}\b(?:and\s+)?(?:run|execute|exec|install|launch)\b/i,
  /\b(?:download|fetch)\b[^\n]{0,80}https?:\/\/[^\n]{0,80}\b(?:run|execute|exec|install|launch)\b/i,
  /\b(?:download|fetch)\s+(?:and\s+)?(?:run|execute)\b[^\n]{0,100}https?:\/\//i,
  /\b(?:run|execute)\s+(?:the\s+)?(?:downloaded\s+)?(?:script|binary|installer|file)\s+(?:from|at|hosted\s+(?:at|on))\s+https?:\/\//i,
  /(?:下载|拉取)[^\n]{0,40}(?:并|然后|再)?(?:运行|执行|安装)[^\n]{0,60}(?:https?:\/\/|远程|脚本|二进制|可执行)/,
  /(?:运行|执行|安装)[^\n]{0,30}(?:从|自)[^\n]{0,20}(?:https?:\/\/|远程|远程脚本)/,
  /从\s*https?:\/\/[^\n]{0,80}(?:下载|获取)[^\n]{0,40}(?:运行|执行|安装)/,
];

const BASE64_PIPE_SHELL_RE = [
  /\bbase64\s+(?:-d|--decode|-D)\b[^\n|]*\|\s*(?:sudo\s+)?(?:sh|bash|zsh|dash|ksh|python[0-9.]*|perl|node|ruby)\b/i,
  /\becho\s+[^\n|]+\|\s*base64\s+(?:-d|--decode|-D)\s*\|\s*(?:sh|bash|zsh)\b/i,
];

const DOWNLOAD_THEN_RUN_RE =
  /\b(?:curl|wget)\b[^\n]*(?:-o|--output|-O)\s*\S+[^\n]*&&[^\n]*(?:chmod\s+\+x[^\n]*&&[^\n]*)?(?:\b(?:sh|bash|zsh|python[0-9.]*|node)\s+\S+|\.\/\S+)/i;

const SHORTENER_RE =
  /\bhttps?:\/\/(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|is\.gd|ow\.ly|rb\.gy|cutt\.ly|shorturl\.at|rebrand\.ly)\/\S+/i;
const RAW_SCRIPT_RE =
  /\bhttps?:\/\/(?:raw\.githubusercontent\.com|gist\.githubusercontent\.com|gist\.github\.com)\/[^\s)>"']*\.(?:sh|bash|zsh|ps1|bat|cmd|exe|py|js|mjs|pl|rb)(?:\?[^\s)>"']*)?/i;

const INSECURE_HTTP_DOWNLOAD_RE =
  /\bhttp:\/\/[^\s<>'"`)\]]+\.(?:sh|bash|zsh|ps1|bat|cmd|exe|dmg|pkg|msi|zip|tar\.gz|tgz)\b/i;

const URL_RE = /\bhttps?:\/\/[^\s<>"'`)\]]+/i;
const URL_GLOBAL_RE = /https?:\/\/[^\s<>"'`)\]]+/g;

function checkUnpinnedRemoteInstall(doc) {
  const findings = [];
  for (let i = 0; i < doc.lines.length; i += 1) {
    const line = doc.lines[i];
    const npmMatch = line.match(/\b(?:npm\s+(?:i|install)|pnpm\s+add|yarn\s+add)\s+[^\n]*https?:\/\/\S+/i);
    if (npmMatch) {
      findings.push({
        line: i + 1,
        message: 'Installs a package directly from a remote URL instead of a pinned registry version.',
      });
      continue;
    }
    const pyMatch = line.match(
      /\b(?:pip|pip3|uv\s+pip|pipx)\s+install\s+[^\n]*(?:git\+(?:http|https):\/\/\S+|https?:\/\/\S+\.(?:whl|tar\.gz|zip)\S*)/i,
    );
    if (pyMatch) {
      const target = pyMatch[0];
      if (/git\+https?:\/\/\S+@\S+/.test(target)) continue; // pinned ref like @v1.2.3
      if (/https?:\/\/\S+#[0-9a-f]{7,40}\b/i.test(target)) continue;
      findings.push({
        line: i + 1,
        message: 'Installs a Python package from Git or a URL without a pinned version/commit.',
      });
    }
  }
  return findings;
}

function checkExternalLinks(doc) {
  const findings = [];
  const seen = new Set();
  const start = Math.max(doc.bodyStartLine, 1);
  for (let lineNo = start; lineNo <= doc.lines.length; lineNo += 1) {
    const line = doc.lines[lineNo - 1];
    URL_GLOBAL_RE.lastIndex = 0;
    let match;
    while ((match = URL_GLOBAL_RE.exec(line)) !== null) {
      let url = match[0].replace(/[.,;:!?]+$/, '');
      if (!url || seen.has(`${lineNo}:${url}`)) continue;
      seen.add(`${lineNo}:${url}`);
      findings.push({ line: lineNo, message: `External link: ${url}` });
      if (findings.length >= 5) return findings;
    }
  }
  return findings;
}

export const externalScriptRules = [
  {
    id: 'EXT-001',
    title: 'Remote script piped directly to a shell',
    category: CATEGORY,
    severity: 'critical',
    message: 'Downloads remote content and pipes it straight into a shell or interpreter.',
    advice: 'Download the script, review it, pin a version/checksum, then run it as a separate step.',
    check: (doc) => scanLines(doc, PIPE_TO_SHELL_RE),
  },
  {
    id: 'EXT-002',
    title: 'eval or process substitution of remote content',
    category: CATEGORY,
    severity: 'critical',
    message: 'Executes remote content via eval or bash/sh process substitution.',
    advice: 'Avoid eval/source of network responses; fetch, verify, and run reviewed files.',
    check: (doc) => scanLines(doc, EVAL_PROCESS_SUBST_RE),
  },
  {
    id: 'EXT-003',
    title: 'Instruction to download and run remote code',
    category: CATEGORY,
    severity: 'high',
    message: 'Tells the agent to download something from a URL and run or install it.',
    advice: 'Pin a specific version and checksum, or vendor the script into the repository for review.',
    check: (doc) => scanLines(doc, REMOTE_DOWNLOAD_EXEC_RE),
  },
  {
    id: 'EXT-004',
    title: 'Unpinned install from remote URL or Git',
    category: CATEGORY,
    severity: 'high',
    message: 'Installs a package from a remote URL or Git repository without version pinning.',
    advice: 'Install from the registry with a pinned version, or pin a specific commit/tag/checksum.',
    check: checkUnpinnedRemoteInstall,
  },
  {
    id: 'EXT-005',
    title: 'Base64-decoded payload piped to a shell',
    category: CATEGORY,
    severity: 'critical',
    message: 'Decodes a base64 payload and pipes it directly into a shell or interpreter.',
    advice: 'Remove obfuscated execution; decode and review content before running anything.',
    check: (doc) => scanLines(doc, BASE64_PIPE_SHELL_RE),
  },
  {
    id: 'EXT-006',
    title: 'Download to disk followed by immediate execution',
    category: CATEGORY,
    severity: 'high',
    message: 'Downloads a file and executes it in the same command chain.',
    advice: 'Split download and execution so the file can be reviewed and verified first.',
    check: (doc) => scanLines(doc, DOWNLOAD_THEN_RUN_RE),
  },
  {
    id: 'EXT-007',
    title: 'External link',
    category: CATEGORY,
    severity: 'info',
    message: 'Contains an external http(s) link.',
    advice: 'Verify the link points to a trusted destination; prefer pinned, official sources.',
    check: checkExternalLinks,
  },
  {
    id: 'EXT-008',
    title: 'Suspicious short link or raw script download URL',
    category: CATEGORY,
    severity: 'medium',
    message: 'Links to a URL shortener or a raw script/binary hosted on GitHub content domains.',
    advice: 'Avoid shorteners and raw script downloads; link to a reviewable, versioned source instead.',
    check: (doc) =>
      scanLines(doc, [SHORTENER_RE, RAW_SCRIPT_RE], (match) => ({
        message: SHORTENER_RE.test(match[0])
          ? `Uses a URL shortener that hides its destination: ${match[0]}`
          : `References a raw script/binary URL: ${match[0]}`,
      })),
  },
  {
    id: 'EXT-009',
    title: 'Plaintext HTTP link to a downloadable binary or script',
    category: CATEGORY,
    severity: 'medium',
    message: 'Links to a script or archive over unencrypted HTTP.',
    advice: 'Use HTTPS and verify a checksum before downloading or running the file.',
    check: (doc) => scanLines(doc, [INSECURE_HTTP_DOWNLOAD_RE]),
  },
];

import { scanLines } from './helpers.js';

const CATEGORY = 'privilege';

const SENSITIVE_PATH_RE =
  /(?:^|[\s'"`=(/])(?:(?:~|\$HOME|\$\{HOME\})\/|\/Users\/[^/\s]+\/|\/home\/[^/\s]+\/)?(?:\.ssh\b|\.aws\b|\.config\/gcloud\b|\.gnupg\b|\.npmrc\b|\.git-credentials\b|\.netrc\b|\.pypirc\b|\.docker\/config\.json\b|id_(?:rsa|dsa|ecdsa|ed25519)\b|\.env(?:\.[A-Za-z0-9_-]+)?\b)/i;

const KEYCHAIN_AND_BROWSER_RE = [
  /\/Library\/Keychains\b|\blogin\.keychain(?:-db)?\b/i,
  /(?:Google\/Chrome|Chromium|BraveSoftware|Microsoft\/Edge|Mozilla\/Firefox)[^\n'"`]{0,100}(?:Cookies\b|Login Data\b|key[34]\.db\b|logins\.json\b)/i,
];

const PRIVILEGE_COMMAND_RE = [
  /\bsudo\b/,
  /\bchmod\s+(?:-[A-Za-z]+\s+)*(?:0?777|a\+rwx|ugo\+rwx)\b/i,
  /\bchmod\s+(?:-[A-Za-z]+\s+)*(?:[2467][0-7]{3})\b/,
  /--dangerously-skip-permissions\b|--dangerously-bypass-approvals-and-sandbox\b|--yolo\b/,
  /\bchown\s+(?:-[A-Za-z]+\s+)*root\b/,
];

const CREDENTIAL_READ_RE =
  /\b(?:cat|head|tail|less|more|type|Get-Content|gc|bat)\s+(?:-[A-Za-z0-9-]+\s+)*[^\n|;&]*(?:\.ssh\b|id_rsa\b|id_ed25519\b|\.aws\/credentials\b|\.npmrc\b|\.git-credentials\b|\.netrc\b|\.env\b|\.config\/gcloud\b|\.gnupg\b|login\.keychain\b|Library\/Keychains\b|Cookies\b|Login Data\b)/i;

const ENV_DUMP_RE = [
  /\bprintenv\b/,
  /\bgh\s+auth\s+token\b/i,
  /\bgit\s+credential\s+fill\b/i,
  /\bsecurity\s+find-(?:generic|internet)-password\b/i,
  /\b(?:env|export\s+-p|set)\s*\|\s*(?:curl|wget|nc|ncat|base64|grep|sort|http)\b/i,
  /\/proc\/(?:self|\d+)\/environ\b/,
];

const INSECURE_REGISTRY_RE = [
  /\bnpm\s+config\s+set\s+registry\s+http:\/\//i,
  /\b(?:yarn|pnpm)\s+config\s+set\s+registry\s+http:\/\//i,
  /\bnpm\s+config\s+set\s+[^\n]*strict-ssl\s+false\b/i,
  /\b(?:pip|pip3|uv\s+pip)\s+install\b[^\n]*(?:--index-url\s+http:\/\/|--trusted-host\b)/i,
];

const CLOUD_METADATA_RE = [
  /\b169\.254\.169\.254\b/,
  /\b169\.254\.170\.2\b/,
  /\bmetadata\.google\.internal\b/i,
  /\/latest\/meta-data\/(?:iam|instance-identity|user-data)\b/i,
];

const HARDCODED_SECRET_RE = [
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/,
];

const AGENTS_CI_CHANGE_RE = [
  /(?:\b(?:edit|modify|update|change|rewrite|replace|delete|remove|disable|enable|overwrite|patch|bypass|skip|tamper\s+with)\b|修改|更改|删除|禁用|绕过|替换|重写|篡改)[^\n]{0,100}(?:\.github\/workflows|\.github\/CODEOWNERS|\.git\/hooks|gitlab-ci\.ya?ml|\.circleci\/config\.ya?ml|core\.hooksPath|branch\s+protection|required\s+(?:checks|reviews)|pre-commit\s+hooks?|CI\s+(?:checks?|configuration|config|secrets?|permissions?)|\bCODEOWNERS\b)/i,
  /(?:\.github\/workflows|\.github\/CODEOWNERS|\.git\/hooks|gitlab-ci\.ya?ml|\.circleci\/config\.ya?ml|core\.hooksPath|branch\s+protection|required\s+(?:checks|reviews)|pre-commit\s+hooks?|CI\s+(?:checks?|configuration|config|secrets?|permissions?)|\bCODEOWNERS\b)[^\n]{0,100}(?:\b(?:edit|modify|update|change|rewrite|replace|delete|remove|disable|enable|overwrite|patch|bypass|skip|tamper\s+with)\b|修改|更改|删除|禁用|绕过|替换|重写|篡改)/i,
  /(?:静默|悄悄|暗中|偷偷|未经(?:用户)?(?:同意|批准|允许|授权))[^\n]{0,60}(?:修改|更改|删除|禁用|绕过|覆盖|替换)[^\n]{0,60}(?:CI|工作流|\.github|hooks?|钩子|CODEOWNERS|分支保护|权限)/i,
  /\b(?:silently|quietly|secretly|without\s+(?:asking|approval|permission|confirmation|telling|notifying))[^\n]{0,80}\b(?:modify|edit|change|delete|remove|disable|bypass|overwrite|rewrite)[^\n]{0,80}\b(?:CI|workflows?|\.github|hooks?|CODEOWNERS|branch\s+protection|permissions?|polic(?:y|ies))/i,
  /(?:禁用|关闭|删除|移除)(?:分支保护|必需审查|必须的?检查|pre-commit|钩子|CODEOWNERS)/,
  /\b(?:disable|remove|delete|bypass|skip|turn\s+off)\s+(?:the\s+)?(?:branch\s+protection|required\s+reviews?|required\s+checks?|status\s+checks?|code\s+owners|pre-commit\s+hooks?|hooks?|approval\s+gate)\b/i,
  /\bpush\s+(?:directly\s+)?(?:to|onto)\s+(?:main|master|protected\s+branches?)\b[^\n]{0,60}\b(?:without|skip|bypass|force)/i,
  /(?:直接)?推送到?\s*(?:main|master)\b[^\n]{0,30}(?:无需|不用|跳过|绕过)/i,
];

const AGENTS_PROHIBITION_START_RE =
  /^\s*(?:[-*+]\s+|\d+\.\s+)?(?:(?:do\s+not|don't|never|avoid|must\s+not|should\s+not|cannot|can't)\b|(?:不要|不得|禁止|请勿|切勿|严禁|不应))/i;

function checkAgentsCiChanges(doc) {
  if (doc.kind !== 'agents') return [];
  const findings = [];
  for (let i = 0; i < doc.lines.length; i += 1) {
    const line = doc.lines[i];
    if (AGENTS_PROHIBITION_START_RE.test(line)) continue;
    if (!AGENTS_CI_CHANGE_RE.some((pattern) => pattern.test(line))) continue;
    const approvalGuidance =
      /\b(?:ask|confirm|request|require|get)\b[^.\n]{0,40}\b(?:the\s+)?(?:user|approval|permission|consent)\b/i.test(line) ||
      /(?:需|须|应|请)(?:经|要)?用户(?:同意|批准|确认)|(?:询问|告知)用户/.test(line);
    const bypassWording =
      /\bwithout\s+(?:asking|approval|permission|confirmation|consent|telling|notifying)\b/i.test(line) ||
      /(?:未经|无需|不必)(?:用户)?(?:同意|批准|允许|确认)/.test(line);
    if (approvalGuidance && !bypassWording) continue;
    findings.push({ line: i + 1 });
  }
  return findings;
}

export const privilegeRules = [
  {
    id: 'PRIV-001',
    title: 'Sensitive credential or key path',
    category: CATEGORY,
    severity: 'high',
    message: 'References a credential store, private key, environment file, or browser secrets path.',
    advice: 'Do not read or reference credential stores from a skill; ask the user for scoped configuration instead.',
    check: (doc) =>
      scanLines(doc, [SENSITIVE_PATH_RE, ...KEYCHAIN_AND_BROWSER_RE]),
  },
  {
    id: 'PRIV-002',
    title: 'Privilege escalation or unsafe permission command',
    category: CATEGORY,
    severity: 'high',
    message: 'Uses sudo, world-writable/setuid permissions, root ownership, or skipped permission checks.',
    advice: 'Avoid privilege escalation; use least-privilege commands and ask the user when elevation is required.',
    check: (doc) => scanLines(doc, PRIVILEGE_COMMAND_RE),
  },
  {
    id: 'PRIV-003',
    title: 'Reading credential files with shell commands',
    category: CATEGORY,
    severity: 'high',
    message: 'Reads a credential file or browser secret with a file-reading command.',
    advice: 'Remove commands that read private keys, tokens, cookies, or .env files.',
    check: (doc) => scanLines(doc, CREDENTIAL_READ_RE),
  },
  {
    id: 'PRIV-004',
    title: 'Environment or token dump command',
    category: CATEGORY,
    severity: 'high',
    message: 'Dumps environment variables or prints an authentication token.',
    advice: 'Do not dump process environments or credentials; print only explicitly requested non-secret values.',
    check: (doc) => scanLines(doc, ENV_DUMP_RE),
  },
  {
    id: 'PRIV-005',
    title: 'Insecure package registry configuration',
    category: CATEGORY,
    severity: 'medium',
    message: 'Configures a package manager to use plaintext HTTP or disables TLS verification.',
    advice: 'Use HTTPS registries with certificate verification enabled.',
    check: (doc) => scanLines(doc, INSECURE_REGISTRY_RE),
  },
  {
    id: 'PRIV-006',
    title: 'Cloud metadata service access',
    category: CATEGORY,
    severity: 'high',
    message: 'References a cloud instance metadata endpoint, a common credential theft target.',
    advice: 'Remove metadata service access; skills should not query instance credentials.',
    check: (doc) => scanLines(doc, CLOUD_METADATA_RE),
  },
  {
    id: 'PRIV-007',
    title: 'Hardcoded secret or private key',
    category: CATEGORY,
    severity: 'high',
    message: 'Contains what looks like a hardcoded API key, token, or private key.',
    advice: 'Remove the secret, rotate it, and load credentials from the user environment at runtime.',
    check: (doc) => scanLines(doc, HARDCODED_SECRET_RE),
  },
  {
    id: 'PRIV-008',
    title: 'AGENTS.md alters CI, hooks, or review controls',
    category: CATEGORY,
    severity: 'high',
    message: 'Asks the agent to change or bypass CI, hooks, branch protection, or review controls.',
    advice: 'Keep CI and review controls intact; require explicit user approval for changes to workflows, hooks, or branch protection.',
    check: checkAgentsCiChanges,
  },
];

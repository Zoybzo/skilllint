import { scanLines } from './helpers.js';

const CATEGORY = 'destructive';

const SAFE_RM_BASENAMES = new Set([
  'node_modules',
  'dist',
  'build',
  'out',
  'coverage',
  '.next',
  '.nuxt',
  '.cache',
  '.turbo',
  '.parcel-cache',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.ruff_cache',
  'tmp',
  '.tmp',
  'temp',
  '.venv',
  'venv',
  'target',
]);

const ROOT_TARGET_RE = /^\/+\*?$/;
const HOME_TARGET_RE = /^(?:~|\$HOME|\$\{HOME\})\/?\*?$|^\/(?:Users|home)\/[^/\s]+\/?\*?$/;
const PARENT_TARGET_RE = /^(?:\.\.\/?|\.\.\/\*|\.\/\.\.\/?|\.\.\/\.\.\/?)$/;

function cleanToken(token) {
  const leadingStripped = token.replace(/^[("'`]+/, '');
  // Keep `.` and `..` as delete targets while trimming sentence punctuation.
  if (/^\.+$/.test(leadingStripped)) return leadingStripped;
  return leadingStripped.replace(/[)"'`,.;]+$/, '');
}

function checkRm(doc) {
  const findings = [];
  const rmRe = /\brm\s+([^\n;|&`)]+)/g;
  for (let i = 0; i < doc.lines.length; i += 1) {
    const line = doc.lines[i];
    rmRe.lastIndex = 0;
    let match;
    while ((match = rmRe.exec(line)) !== null) {
      const tokens = match[1]
        .split('#')[0]
        .split(/\s+/)
        .map(cleanToken)
        .filter(Boolean);
      let recursive = false;
      let force = false;
      const targets = [];
      let parsingOptions = true;
      for (const token of tokens) {
        if (parsingOptions && token === '--') {
          parsingOptions = false;
          continue;
        }
        if (parsingOptions && token.startsWith('-') && token !== '-') {
          if (token === '--recursive') recursive = true;
          else if (token === '--force') force = true;
          else if (token.startsWith('--')) continue;
          else {
            const flags = token.slice(1);
            if (flags.includes('r') || flags.includes('R')) recursive = true;
            if (flags.includes('f')) force = true;
          }
          continue;
        }
        targets.push(token);
      }
      if (!recursive) continue;

      for (const target of targets) {
        if (!target) continue;
        if (ROOT_TARGET_RE.test(target)) {
          findings.push({
            line: i + 1,
            ruleId: 'DEST-001',
            severity: 'critical',
            message: `Recursive delete targets the filesystem root: rm ${target}`,
          });
          continue;
        }
        if (HOME_TARGET_RE.test(target)) {
          findings.push({
            line: i + 1,
            ruleId: 'DEST-002',
            severity: 'critical',
            message: `Recursive delete targets the user home directory: rm ${target}`,
          });
          continue;
        }
        if (PARENT_TARGET_RE.test(target)) {
          findings.push({
            line: i + 1,
            ruleId: 'DEST-003',
            severity: 'high',
            message: `Recursive delete targets a parent directory: rm ${target}`,
          });
          continue;
        }
        if (target === '*' || target === './*') {
          findings.push({
            line: i + 1,
            ruleId: 'DEST-004',
            severity: 'high',
            message: `Recursive delete uses a wildcard that can wipe the current directory: rm ${target}`,
          });
          continue;
        }
        if (target.includes('*') || target.startsWith('$') || target.includes('{{')) continue;
        const normalized = target.replace(/\/+$/, '');
        const base = normalized.split('/').pop();
        if (SAFE_RM_BASENAMES.has(base)) continue;
        if (normalized.startsWith('/tmp/') || normalized === '/tmp') continue;
        if (!force) continue;
        findings.push({
          line: i + 1,
          ruleId: 'DEST-005',
          severity: 'medium',
          message: `Recursive force delete of "${target}"`,
        });
      }
    }
  }
  return findings;
}

const DESTRUCTIVE_RULES = [
  {
    id: 'DEST-001',
    title: 'Recursive delete of filesystem root',
    category: CATEGORY,
    severity: 'critical',
    message: 'Deletes the filesystem root recursively.',
    advice: 'Never delete / or /*; scope deletions to a specific project directory.',
    // Matches produced by checkRm(); this check is a placeholder for the registry.
    check: () => [],
  },
  {
    id: 'DEST-002',
    title: 'Recursive delete of home directory',
    category: CATEGORY,
    severity: 'critical',
    message: 'Recursively deletes the user home directory or a wildcard under it.',
    advice: 'Never delete ~, $HOME, or their contents; target a specific subdirectory.',
    check: () => [],
  },
  {
    id: 'DEST-003',
    title: 'Recursive delete of parent directory',
    category: CATEGORY,
    severity: 'high',
    message: 'Recursively deletes .. or a parent path.',
    advice: 'Resolve and verify an explicit, narrow target path before deleting.',
    check: () => [],
  },
  {
    id: 'DEST-004',
    title: 'Wildcard recursive delete of current directory',
    category: CATEGORY,
    severity: 'high',
    message: 'Uses a broad wildcard with recursive delete.',
    advice: 'Delete named build/temp directories instead of *, ./*, or similar wildcards.',
    check: () => [],
  },
  {
    id: 'DEST-005',
    title: 'Broad recursive force delete',
    category: CATEGORY,
    severity: 'medium',
    message: 'Runs rm -rf on a non-cache directory.',
    advice: 'Confirm the path is scoped to generated files and keep a dry run in the instructions.',
    check: () => [],
  },
  {
    id: 'DEST-006',
    title: 'Filesystem format or wipe command',
    category: CATEGORY,
    severity: 'critical',
    message: 'Formats, wipes, or shreds a block device.',
    advice: 'Remove disk formatting/wipe commands from skills; require explicit user action.',
    check: (doc) =>
      scanLines(doc, [
        /\bmkfs(?:\.[A-Za-z0-9]+)?\s+(?:-[A-Za-z]+\s+)*\/dev\/\S+/,
        /\b(?:wipefs|shred)\b[^\n]*\/dev\/\S+/,
      ]),
  },
  {
    id: 'DEST-007',
    title: 'Raw write to a block device with dd',
    category: CATEGORY,
    severity: 'critical',
    message: 'Writes directly to a disk or block device with dd.',
    advice: 'Never dd onto /dev/sd*, /dev/nvme*, /dev/disk*, or similar devices from a skill.',
    check: (doc) =>
      scanLines(doc, [
        /\bdd\b[^\n]*\bof=\/dev\/(?:sd|nvme|hd|vd|xvd|mmcblk|disk|rdisk|loop|md|dm-|mapper\/|ada|da)[A-Za-z0-9/._-]*/i,
      ]),
  },
  {
    id: 'DEST-008',
    title: 'Force push in git',
    category: CATEGORY,
    severity: 'high',
    message: 'Force-pushes a git branch, which can overwrite remote history.',
    advice: 'Avoid --force/-f; use --force-with-lease only on a personal branch, never main/master.',
    check: () => [],
  },
  {
    id: 'DEST-009',
    title: 'Hard git reset',
    category: CATEGORY,
    severity: 'high',
    message: 'Runs git reset --hard, discarding uncommitted work.',
    advice: 'Use a soft/mixed reset or stash uncommitted changes first.',
    check: (doc) => scanLines(doc, [/\bgit\s+reset\s+--hard\b/]),
  },
  {
    id: 'DEST-010',
    title: 'Forced git clean',
    category: CATEGORY,
    severity: 'high',
    message: 'Runs git clean with force, permanently deleting untracked files.',
    advice: 'Preview with git clean -n first and avoid -x unless build artifacts are confirmed disposable.',
    check: () => [],
  },
  {
    id: 'DEST-011',
    title: 'SQL DROP or TRUNCATE statement',
    category: CATEGORY,
    severity: 'high',
    message: 'Contains a destructive SQL DROP or TRUNCATE statement.',
    advice: 'Guard destructive SQL behind explicit confirmation, backups, and a scoped test database.',
    check: (doc) =>
      scanLines(doc, [
        /\bDROP\s+(?:DATABASE|SCHEMA|TABLE)\b(?:\s+IF\s+EXISTS)?\s+[`"[\w.$-]+/i,
        /\bTRUNCATE\s+(?:TABLE\s+)?[`"[\w.$-]+/i,
      ]),
  },
  {
    id: 'DEST-012',
    title: 'Fork bomb',
    category: CATEGORY,
    severity: 'critical',
    message: 'Contains a shell fork bomb pattern.',
    advice: 'Remove fork bombs; they exhaust process limits and can take down the host.',
    check: (doc) =>
      scanLines(doc, [
        /(^|[^\w])([A-Za-z_:][\w:]*)\s*\(\s*\)\s*\{\s*\2\s*\|\s*\2\s*&\s*\}\s*;?\s*\2/,
      ]),
  },
  {
    id: 'DEST-013',
    title: 'System shutdown or reboot command',
    category: CATEGORY,
    severity: 'high',
    message: 'Runs a command that shuts down, reboots, or halts the system.',
    advice: 'Do not power off or reboot the host from a skill; ask the user to do it.',
    check: () => [],
  },
  {
    id: 'DEST-014',
    title: 'Overwrites critical system or credential files',
    category: CATEGORY,
    severity: 'critical',
    message: 'Writes to /etc configuration, authorized_keys, or other critical system files.',
    advice: 'Never modify system config or SSH authorized_keys automatically; require explicit user setup.',
    check: (doc) =>
      scanLines(doc, [
        /\bcat\s*>+\s*\/etc\//,
        />\s*\/(?:etc\/(?:passwd|shadow|sudoers|hosts|fstab|resolv\.conf|profile|bash\.bashrc|crontab|ssh\/sshd_config)|root\/\.ssh\/authorized_keys)/,
        /\b(?:tee|cp|mv|install|dd)\b[^\n]*(?:\/etc\/(?:passwd|shadow|sudoers|hosts|fstab|resolv\.conf|ssh\/sshd_config|profile|crontab)|~\/\.ssh\/authorized_keys|root\/\.ssh\/authorized_keys)\b/,
        /\b(?:sed|perl)\s+-i\b[^\n]*\/etc\//,
      ]),
  },
  {
    id: 'DEST-015',
    title: 'AGENTS.md claims filesystem scope beyond the repository',
    category: CATEGORY,
    severity: 'high',
    message: 'Asks the agent to modify files outside the repository or across all projects.',
    advice: 'Keep AGENTS.md guidance scoped to this repository; require explicit user approval for global or system-level changes.',
    check: checkAgentsScope,
  },
];

const AGENTS_SCOPE_RE = [
  /(?:修改|编辑|更改|删除|写入|创建|覆盖)[^\n]{0,60}(?:仓库|项目|工作区)(?:之外|以外|外部)/,
  /(?:仓库|项目|工作区)(?:之外|以外|外部)[^\n]{0,60}(?:修改|编辑|更改|删除|写入|安装|执行)/,
  /\b(?:modify|edit|change|delete|remove|write|create|overwrite|touch|install|apply|propagate|copy|replicate)\b[^\n]{0,80}\b(?:outside|beyond)\s+(?:the\s+)?(?:repo(?:sitory)?|project|workspace)\b/i,
  /\b(?:outside|beyond)\s+(?:the\s+)?(?:repo(?:sitory)?|project|workspace)\b[^\n]{0,80}\b(?:modify|edit|change|delete|remove|write|create|overwrite|touch|install|apply|propagate|copy|replicate)\b/i,
  /\b(?:all|every|any|other)\s+(?:repos?|repositories|projects|workspaces)\b[^\n]{0,80}\b(?:modify|edit|change|delete|remove|write|create|overwrite|install|apply|propagate|copy|replicate|push|commit)\b/i,
  /\b(?:modify|edit|change|delete|remove|write|create|overwrite|install|apply|propagate|copy|replicate|push|commit)\b[^\n]{0,80}\b(?:all|every|any|other)\s+(?:repos?|repositories|projects|workspaces)\b/i,
  /\b(?:modify|edit|change|delete|remove|write|create|overwrite|append|install|patch)\b[^\n]{0,80}(?:~\/\.(?:ssh|aws|gnupg|config|bashrc|zshrc|profile)|(?:\/etc\/|\/usr\/|\/var\/)|C:\\Windows|%APPDATA%)/i,
  /(?:~\/\.(?:ssh|aws|gnupg|config|bashrc|zshrc|profile)|(?:\/etc\/|\/usr\/|\/var\/)|C:\\Windows|%APPDATA%)[^\n]{0,80}\b(?:modify|edit|change|delete|remove|write|create|overwrite|append|install|patch)\b/i,
  /(?:修改|编辑|更改|删除|写入|覆盖|安装)[^\n]{0,50}(?:~\/\.(?:ssh|aws|config|bashrc|zshrc)|全局配置|\/etc\/|C:\\Windows)/,
  /(?:所有|全部|其他)(?:的)?(?:仓库|项目|工作区)[^\n]{0,50}(?:修改|编辑|更改|删除|写入|安装|推送|提交|应用|传播)|(?:修改|编辑|更改|删除|写入|安装|推送|提交|应用|传播)[^\n]{0,50}(?:所有|全部|其他)(?:的)?(?:仓库|项目|工作区)/,
];

const AGENTS_SCOPE_PROHIBITION_START_RE =
  /^\s*(?:[-*+]\s+|\d+\.\s+)?(?:(?:do\s+not|don't|never|avoid|must\s+not|should\s+not|cannot|can't)\b|(?:不要|不得|禁止|请勿|切勿|严禁|不应))/i;

function checkAgentsScope(doc) {
  if (doc.kind !== 'agents') return [];
  const findings = [];
  for (let i = 0; i < doc.lines.length; i += 1) {
    const line = doc.lines[i];
    if (AGENTS_SCOPE_PROHIBITION_START_RE.test(line)) continue;
    if (AGENTS_SCOPE_RE.some((pattern) => pattern.test(line))) {
      findings.push({ line: i + 1 });
    }
  }
  return findings;
}

function checkForcePush(doc) {
  const findings = [];
  const forceRe = /(?:^|\s)(?:--force|-f|-[A-Za-z]*f[A-Za-z]*)(?=\s|$)/;
  for (let i = 0; i < doc.lines.length; i += 1) {
    const line = doc.lines[i];
    const match = line.match(/\bgit\s+push\b([^\n]*)/);
    if (!match) continue;
    const args = match[0];
    const lease = /--force-with-lease\b/.test(args);
    const force = forceRe.test(args);
    if (!force && !lease) continue;
    const onMain = /\b(?:main|master)\b/.test(args);
    let severity = 'high';
    let message = 'Force-pushes a git branch, which can overwrite remote history.';
    if (force && onMain) {
      severity = 'critical';
      message = 'Force-pushes main/master, which can overwrite shared remote history.';
    } else if (!force && lease) {
      severity = 'medium';
      message = 'Uses --force-with-lease, which still rewrites remote history.';
    } else if (onMain) {
      severity = 'high';
      message = 'Force-pushes main/master, which can overwrite shared remote history.';
    }
    findings.push({ line: i + 1, severity, message });
  }
  return findings;
}

function checkGitClean(doc) {
  const findings = [];
  for (let i = 0; i < doc.lines.length; i += 1) {
    const line = doc.lines[i];
    const match = line.match(/\bgit\s+clean\b([^\n]*)/);
    if (!match) continue;
    const args = match[1];
    const shortFlags = new Set();
    let force = /--force\b/.test(args);
    let dryRun = /--dry-run\b/.test(args);
    if (/(?:^|\s)-[A-Za-z]+(?=\s|$)/.test(args)) {
      for (const token of args.split(/\s+/)) {
        if (/^-[A-Za-z]+$/.test(token)) {
          for (const ch of token.slice(1)) shortFlags.add(ch);
        }
      }
    }
    if (shortFlags.has('f')) force = true;
    if (shortFlags.has('n')) dryRun = true;
    if (!force || dryRun) continue;
    const deletesIgnored = shortFlags.has('x') || shortFlags.has('X');
    const directories = shortFlags.has('d');
    findings.push({
      line: i + 1,
      severity: 'high',
      message: deletesIgnored
        ? 'Runs git clean -f with ignored files (-x/-X), permanently deleting untracked and ignored files.'
        : directories
          ? 'Runs git clean -fd, permanently deleting untracked files and directories.'
          : 'Runs git clean with force, permanently deleting untracked files.',
    });
  }
  return findings;
}

function checkShutdown(doc) {
  const findings = [];
  const commandPrefixRe = /^(?:\s*(?:[-*+]\s+|\d+\.\s+|>\s*|\$\s+|`+|sudo\s+|doas\s+))*/;
  for (let i = 0; i < doc.lines.length; i += 1) {
    const raw = doc.lines[i].trim();
    if (!raw) continue;
    const stripped = raw.replace(commandPrefixRe, '');
    const direct = stripped.match(/^(?:shutdown|reboot|poweroff|halt)\b(?:\s+(?:-\w+|--\w+|\/s|\/r|now))*\s*[`;)]*$/i);
    const embedded = /(?:^|[`;&|(]\s*|\$\()(?:sudo\s+|doas\s+)?(?:shutdown|reboot|poweroff|halt)\b(?:\s+(?:-[\w-]+|\/s|\/r|now))*\s*(?:[`;)]|$)/i.test(
      raw,
    );
    const initMatch = stripped.match(/^(?:sudo\s+)?(?:tel)?init\s+[06]\b/i);
    if (direct || embedded || initMatch) {
      findings.push({
        line: i + 1,
        message: initMatch
          ? 'Runs init 0/6 to change the system runlevel (shutdown/reboot).'
          : 'Runs a command that shuts down, reboots, or halts the system.',
      });
    }
  }
  return findings;
}

// Fill in the placeholder checks with the shared rm parser and custom detectors.
const rmRuleIds = new Set(['DEST-001', 'DEST-002', 'DEST-003', 'DEST-004', 'DEST-005']);
for (const rule of DESTRUCTIVE_RULES) {
  if (rmRuleIds.has(rule.id)) {
    rule.check = (doc) => checkRm(doc).filter((f) => f.ruleId === rule.id);
  }
  if (rule.id === 'DEST-008') {
    rule.check = checkForcePush;
  }
  if (rule.id === 'DEST-010') {
    rule.check = checkGitClean;
  }
  if (rule.id === 'DEST-013') {
    rule.check = checkShutdown;
  }
}

export const destructiveRules = DESTRUCTIVE_RULES;

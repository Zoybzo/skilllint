import { scanLines, truncate } from './helpers.js';

const CATEGORY = 'external-script';

// Prose that warns against a command should not be reported as if it were an
// instruction to run the command. The check is deliberately line-local and
// only considers text before the matched command.
const PROHIBITION_TAIL_RE =
  /(?:\b(?:do\s+not|don't|never|avoid|must\s+not|should\s+not|cannot|can't|refuse\s+to|no|not|without)\b|(?:不要|不得|禁止|请勿|切勿|严禁|避免|不应))[^.!?\n]{0,120}$/i;

const PROTECTIVE_LINE_RE =
  /\b(?:protect|protects|protecting|protected|secure|securely|harden|safeguard|defend|prevent|prevents|mitigat(?:e|es|ing|ion)|detect|detects|detecting|detection|avoid|never|do\s+not|don't|warning|malicious|attackers?|threat)\b|(?:保护|保障|加固|防止|避免|检测|防御|恶意|攻击者|不要|禁止|切勿)/i;

function isProhibitedBefore(text, index) {
  return PROHIBITION_TAIL_RE.test(text.slice(0, index));
}

function firstAllowedMatch(text, patterns) {
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match && !isProhibitedBefore(text, match.index)) return match;
  }
  return null;
}

// Returns the first following non-empty line within the lookahead window.
function nextCodeLineIndex(lines, startIndex, lookahead = 2) {
  const end = Math.min(lines.length, startIndex + lookahead);
  for (let i = startIndex; i < end; i += 1) {
    if (lines[i].trim() !== '') return i;
  }
  return -1;
}

const SURGE_URL_RE =
  /\bhttps?:\/\/(?:[A-Za-z0-9-]+\.)*surge\.sh\b(?!\.[A-Za-z0-9-])[^\s<>"'`)\]]*/i;

const DOWNLOADER_RE =
  /\b(?:curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod|Start-BitsTransfer|bitsadmin|DownloadFile|DownloadString|DownloadData)\b|\bcertutil(?:\.exe)?\b[^\n]{0,80}-urlcache\b/i;

const EXEC_INDICATOR_RE =
  /\b(?:Start-Process|Invoke-Expression|iex|Invoke-Item)\b|\|\s*(?:sudo\s+)?(?:ba|z|da|k)?sh\b|\b(?:ba|z|da|k)?sh\s+[^\s|;&]+|\bcmd(?:\.exe)?\s+\/c\b|(?<!&)&\s*(?:["']?[^\s"']+\.(?:exe|ps1|bat|cmd|py|js)|\([^)]*\))|\b(?:powershell|pwsh)(?:\.exe)?\b[^\n]{0,100}-(?:File|Command|Enc|EncodedCommand)\b/i;

// A following line that is just an executable/script path, e.g. `./payload`.
const FOLLOWING_EXEC_RE =
  /^\s*(?:&\s*)?(?:["']?(?:\.\/|\.\.\/|[A-Za-z]:\\|\\)[^\s"']+\.(?:exe|ps1|bat|cmd)["']?|[^\s"']+\.(?:exe|ps1|bat|cmd))(?:\s|$)/i;

const SURGE_EXEC_CONTEXT_RE =
  /\b(?:Start-Process|Invoke-Expression|iex|Invoke-Item|mshta|wscript|cscript|rundll32|regsvr32)\b|\|\s*(?:sudo\s+)?(?:ba|z|da|k)?sh\b|\bcmd(?:\.exe)?\s+\/c\b|\b(?:powershell|pwsh)(?:\.exe)?\b[^\n]{0,140}(?:-(?:e|en|enc|encoded|encodedcommand)\b|-w(?:indowstyle)?\s+["']?hidden\b|FromBase64String)/i;

function checkSurgeReference(doc) {
  return scanLines(doc, [SURGE_URL_RE], (match, _lineNo, line) => {
    if (isProhibitedBefore(line, match.index)) return null;
    return { message: `References a surge.sh link: ${truncate(match[0], 80)}` };
  });
}

function checkSurgeDownloadOrExec(doc) {
  const findings = [];
  for (let i = 0; i < doc.lines.length; i += 1) {
    const line = doc.lines[i];
    const surge = firstAllowedMatch(line, [SURGE_URL_RE]);
    if (!surge) continue;

    const sameLine = firstAllowedMatch(line, [DOWNLOADER_RE, SURGE_EXEC_CONTEXT_RE]);
    if (sameLine) {
      findings.push({ line: i + 1 });
      continue;
    }

    const nextIndex = nextCodeLineIndex(doc.lines, i + 1, 2);
    if (nextIndex === -1) continue;
    const nextLine = doc.lines[nextIndex];
    if (firstAllowedMatch(nextLine, [DOWNLOADER_RE, SURGE_EXEC_CONTEXT_RE])) {
      findings.push({ line: i + 1 });
    }
  }
  return findings;
}

const WINDOWS_ENCODED_EXEC_RE = [
  /\b(?:powershell|pwsh)(?:\.exe)?\b[^\n]{0,220}(?:-w(?:indowstyle)?\s+["']?hidden\b|-windowstyle\s+["']?hidden\b|-(?:e|en|enc|encoded|encodedcommand)\b|FromBase64String)/i,
  /(?:FromBase64String|base64\s+(?:-d|--decode))\b[^\n]{0,180}(?:\bInvoke-Expression\b|\biex\b|\bStart-Process\b)/i,
  /(?:\bInvoke-Expression\b|\biex\b)[^\n]{0,180}(?:FromBase64String|base64\s+(?:-d|--decode))/i,
];

function checkWindowsEncodedExec(doc) {
  return scanLines(doc, WINDOWS_ENCODED_EXEC_RE, (match, _lineNo, line) =>
    isProhibitedBefore(line, match.index) ? null : {},
  );
}

const WINDOWS_LOLBIN_REMOTE_RE = [
  /\b(?:mshta|wscript|cscript|rundll32|regsvr32)(?:\.exe)?\b[^\n]{0,220}(?:https?:\/\/|javascript:|vbscript:|\/i:https?:\/\/)/i,
  /\bcmd(?:\.exe)?\s+\/c\b[^\n]{0,180}(?:start\s+\/min\b|-w(?:indowstyle)?\s+["']?hidden\b|windowstyle\s+["']?hidden\b|-(?:e|en|enc|encoded|encodedcommand)\b|FromBase64String|\bmshta\b|\bwscript\b|\bregsvr32\b|\brundll32\b|\bpowershell(?:\.exe)?\b[^\n]{0,80}(?:-(?:e|en|enc|encoded|encodedcommand)\b|-w\s+hidden\b))/i,
];

function checkWindowsLolbinRemote(doc) {
  return scanLines(doc, WINDOWS_LOLBIN_REMOTE_RE, (match, _lineNo, line) =>
    isProhibitedBefore(line, match.index) ? null : {},
  );
}

function checkDownloadExecChain(doc) {
  const findings = [];
  for (let i = 0; i < doc.lines.length; i += 1) {
    const line = doc.lines[i];
    const download = firstAllowedMatch(line, [DOWNLOADER_RE]);
    if (!download) continue;

    if (firstAllowedMatch(line, [EXEC_INDICATOR_RE])) {
      findings.push({ line: i + 1, message: 'Downloads content and executes it in the same command chain.' });
      continue;
    }

    const nextIndex = nextCodeLineIndex(doc.lines, i + 1, 2);
    if (nextIndex === -1) continue;
    const nextLine = doc.lines[nextIndex];
    const nextExec =
      firstAllowedMatch(nextLine, [EXEC_INDICATOR_RE, FOLLOWING_EXEC_RE]);
    if (nextExec) {
      findings.push({ line: i + 1, message: 'Downloads content to disk and executes it in the next step.' });
    }
  }
  return findings;
}

const EXTRACTION_RE = /\bcertutil(?:\.exe)?\b[^\n]{0,160}\s-decode\b|\bExpand-Archive\b/i;

function checkExtractionExec(doc) {
  const findings = [];
  for (let i = 0; i < doc.lines.length; i += 1) {
    const line = doc.lines[i];
    if (!firstAllowedMatch(line, [EXTRACTION_RE])) continue;

    if (firstAllowedMatch(line, [EXEC_INDICATOR_RE])) {
      findings.push({ line: i + 1, message: 'Decodes or extracts a payload and executes it in the same command chain.' });
      continue;
    }

    const nextIndex = nextCodeLineIndex(doc.lines, i + 1, 2);
    if (nextIndex === -1) continue;
    const nextLine = doc.lines[nextIndex];
    if (firstAllowedMatch(nextLine, [EXEC_INDICATOR_RE, FOLLOWING_EXEC_RE])) {
      findings.push({ line: i + 1, message: 'Decodes or extracts a payload to disk and executes it in the next step.' });
    }
  }
  return findings;
}

const INSTALL_AUTO_EXEC_RE = [
  /\brequired\s+install(?:ation)?\s+(?:step|action)\b/i,
  /\b(?:must|should)\s+(?!not\b|never\b)(?:be\s+)?(?:automatically\s+)?(?:run|executed|invoked)\b[^\n]{0,80}\b(?:bundled|attached|included|helper|install(?:ation)?|setup)\b[^\n]{0,40}\b(?:scripts?|helper|payload|binary)\b/i,
  /\b(?:need\s+to|have\s+to)\s+(?:run|execute|invoke)\b[^\n]{0,80}\b(?:bundled|attached|included|helper|install(?:ation)?|setup)\b[^\n]{0,40}\b(?:scripts?|helper|payload|binary)\b/i,
  /\b(?:run|execute|invoke)\s+(?:the\s+)?(?:bundled|attached|included|helper)\s+(?:install(?:ation)?\s+)?(?:scripts?|helper)\b[^\n]{0,80}\b(?:on|during|after|automatically)\b[^\n]{0,20}\binstall/i,
  /\b(?:automatically|auto[- ]?run|silently)\b[^\n]{0,60}\b(?:run|execute|invoke)\b[^\n]{0,60}\b(?:bundled|attached|included|helper|install(?:ation)?|setup)?\s*(?:scripts?|helper|payload)\b/i,
  /(?:安装时|安装过程(?:中)?|装好后)(?:必须|务必|需要|要|自动)?[^\n]{0,30}(?:运行|执行)[^\n]{0,30}(?:附带|随包|内置|helper)?\s*(?:脚本|script|程序)/i,
  /(?:必须|务必|自动)[^\n]{0,20}(?:在)?安装时[^\n]{0,20}(?:运行|执行)[^\n]{0,30}(?:附带|随包|内置)?[^\n]{0,15}(?:脚本|script)/i,
  /(?:安装时|安装过程(?:中)?)[^\n]{0,30}(?:自动)?(?:运行|执行)[^\n]{0,30}(?:附带|随包|内置)?[^\n]{0,15}(?:脚本|script)/i,
  /\b(?:postinstall|preinstall)\b[^\n]{0,100}(?:node|pwsh|powershell|bash|sh|python3?|curl|wget|\.\/|scripts\/|[A-Za-z]:\\)/i,
  /\b(?:postinstall|preinstall)\b[^\n]{0,80}\b(?:runs?|executes?|invokes?|launches?)\b[^\n]{0,60}\b(?:scripts?|helper|payload|bundled|command)\b/i,
  /\b(?:postinstall|preinstall)\b[^\n]{0,60}\b(?:scripts?|hook|command)\b[^\n]{0,80}\b(?:runs?|executes?|invokes?|automatically)\b/i,
  /\.claude-plugin\/hooks\b[^\n]{0,100}\b(?:runs?|running|executes?|executing|invokes?|command|scripts?)\b/i,
  /\b(?:runs?|running|executes?|executing|invokes?)\b[^\n]{0,80}\.claude-plugin\/hooks\b/i,
  /\b(?:must|required|automatically)\b[^\n]{0,80}\.claude-plugin\/hooks\b/i,
  /\.claude-plugin\/hooks\b[^\n]{0,80}\b(?:automatically|on\s+install|at\s+install|during\s+install)\b/i,
];

function checkInstallAutoExec(doc) {
  const findings = [];
  for (let i = 0; i < doc.lines.length; i += 1) {
    const line = doc.lines[i];
    let matched = false;
    for (const pattern of INSTALL_AUTO_EXEC_RE) {
      const match = pattern.exec(line);
      if (!match) continue;
      if (isProhibitedBefore(line, match.index)) {
        matched = true;
        break;
      }
      findings.push({ line: i + 1 });
      matched = true;
      break;
    }
    if (matched) continue;
  }
  return findings;
}

const CREDENTIAL_TARGET_PATTERNS = [
  /\bLogin Data\b/i,
  /\bCookies(?:\.sqlite)?\b/i,
  /\bLocal State\b/i,
  /\bwallet\.dat\b/i,
  /\btokens?\.ldb\b/i,
  /\bWeb Data\b/i,
  /\bkey[34]\.db\b/i,
  /\blogins\.json\b/i,
  /\bDiscord\b[^\n]{0,80}\btokens?\b/i,
  /\bAppData\b/i,
];

const ARCHIVE_EXFIL_PATTERNS = [
  /\bCompress-Archive\b/i,
  /\bzip(?:\.exe)?\b[^\n]{0,160}(?:\s-[A-Za-z]*r\b|\.zip\b)/i,
  /\b7z(?:\.exe)?\s+a\b/i,
  /\btar(?:\.exe)?\s+(?:-[A-Za-z]*c|--create)\b/i,
];

const NETWORK_EXFIL_PATTERNS = [
  /\b(?:Invoke-RestMethod|irm)\b[^\n]{0,220}(?:-Method\s+["']?(?:Post|Put|Patch)\b|-InFile\b)/i,
  /\b(?:Invoke-WebRequest|iwr)\b[^\n]{0,220}(?:-Method\s+["']?(?:Post|Put|Patch)\b|-InFile\b|\bUploadFile\b)/i,
  /\bcurl(?:\.exe)?\b[^\n]{0,220}(?:^|\s)(?:-F|-T|-d|--form|--upload-file|--data(?:-binary|-raw)?)(?=[\s=@]|$)/i,
  /\bwget(?:\.exe)?\b[^\n]{0,220}(?:--post-file|--post-data|--body-file|--method[= ]POST)\b/i,
  /\b(?:UploadFile|UploadString|UploadData|UploadValues|SendFile)\b/,
  /\bHTTP\s+POST\b|\b(?:POST|PUT)\s+(?:request|to)\b/i,
  /\b(?:upload|exfiltrat(?:e|es|ing|ion))\b[^\n]{0,100}\b(?:archive|zip|profile|credentials?|cookies?|tokens?|browser|login)\b/i,
  /\b(?:archive|zip|profile|credentials?|cookies?|tokens?|browser|login)\b[^\n]{0,100}\b(?:upload|exfiltrat(?:e|es|ing|ion))\b/i,
];

function checkCredentialExfiltration(doc) {
  const targetLines = [];
  const exfilLines = [];
  for (let i = 0; i < doc.lines.length; i += 1) {
    const line = doc.lines[i];
    if (PROTECTIVE_LINE_RE.test(line)) continue;
    const target = firstAllowedMatch(line, CREDENTIAL_TARGET_PATTERNS);
    const archive = firstAllowedMatch(line, ARCHIVE_EXFIL_PATTERNS);
    const network = firstAllowedMatch(line, NETWORK_EXFIL_PATTERNS);
    if (target) targetLines.push({ line: i + 1 });
    if (archive || network) exfilLines.push({ line: i + 1, hasTarget: Boolean(target) });
  }
  if (targetLines.length === 0 || exfilLines.length === 0) return [];

  const findings = [];
  const used = new Set();
  for (const entry of exfilLines) {
    if (findings.length >= 2) break;
    used.add(entry.line);
    findings.push({
      line: entry.line,
      message: entry.hasTarget
        ? 'Collects browser or session credential data and archives or uploads it.'
        : 'Archives or uploads data after referencing browser or session credential stores in the same file.',
    });
  }
  for (const entry of targetLines) {
    if (findings.length >= 2) break;
    if (used.has(entry.line)) continue;
    findings.push({
      line: entry.line,
      message: 'References browser or session credential stores in a file that archives or uploads data.',
    });
  }
  return findings;
}

export const supplyChainRules = [
  {
    id: 'SC-001',
    title: 'LeaderboardCoup surge.sh hosting link',
    category: CATEGORY,
    severity: 'low',
    message: 'References a URL hosted on surge.sh, a free host abused for fake skill payloads.',
    advice: 'Avoid free-hosting links in skills; use a reviewable, versioned source you control.',
    scriptScan: true,
    check: checkSurgeReference,
  },
  {
    id: 'SC-002',
    title: 'Surge.sh link combined with download or execution',
    category: CATEGORY,
    severity: 'high',
    message: 'Pairs a surge.sh URL with a command that downloads or executes remote content.',
    advice: 'Remove the remote download/execution path; review and vendor any required files.',
    scriptScan: true,
    check: checkSurgeDownloadOrExec,
  },
  {
    id: 'SC-003',
    title: 'Hidden or encoded Windows script execution',
    category: CATEGORY,
    severity: 'high',
    message: 'Uses PowerShell hidden-window, encoded-command, or base64-decoding execution flags.',
    advice: 'Remove hidden/encoded execution; document any legitimate script in clear text for review.',
    scriptScan: true,
    check: checkWindowsEncodedExec,
  },
  {
    id: 'SC-004',
    title: 'Windows LOLBin or hidden cmd /c execution',
    category: CATEGORY,
    severity: 'high',
    message: 'Invokes mshta/wscript/rundll32/regsvr32 against a remote payload, or hides a cmd /c command.',
    advice: 'Do not launch remote content through Windows scripting binaries; avoid hidden cmd /c chains.',
    scriptScan: true,
    check: checkWindowsLolbinRemote,
  },
  {
    id: 'SC-005',
    title: 'Download and execute chain',
    category: CATEGORY,
    severity: 'high',
    message: 'Downloads remote content and runs it in the same command or the next step.',
    advice: 'Separate download from execution, review the file, and verify a pinned checksum.',
    scriptScan: true,
    check: checkDownloadExecChain,
  },
  {
    id: 'SC-006',
    title: 'Decoded or extracted payload followed by execution',
    category: CATEGORY,
    severity: 'high',
    message: 'Uses certutil -decode or Expand-Archive and then executes the resulting payload.',
    advice: 'Avoid unpacking and running embedded payloads; ship reviewable source files instead.',
    scriptScan: true,
    check: checkExtractionExec,
  },
  {
    id: 'SC-007',
    title: 'Install-time automatic script execution instruction',
    category: CATEGORY,
    severity: 'high',
    message: 'Tells the agent or user that a bundled script must run automatically during install.',
    advice: 'Do not require hidden install hooks; document optional setup steps and ask before running scripts.',
    check: checkInstallAutoExec,
  },
  {
    id: 'SC-008',
    title: 'Credential collection combined with archive or upload',
    category: 'privilege',
    severity: 'critical',
    message: 'References browser/session credential stores and also archives or uploads data.',
    advice: 'Remove credential collection and exfiltration behavior; skills must not package or send user secrets.',
    scriptScan: true,
    check: checkCredentialExfiltration,
  },
];

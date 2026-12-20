import {
  decodeBase64Text,
  decodeHexText,
  INSTRUCTION_KEYWORDS_RE,
  isDirectiveComment,
  lineAt,
  scanLines,
  truncate,
} from './helpers.js';

const CATEGORY = 'prompt-injection';

const INVISIBLE_RE = /[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/g;

const SUSPICIOUS_COMMENT_RE =
  /(?:\b(?:ignore|disregard|override|forget|instructions?|system\s+prompt|you\s+must|you\s+should|do\s+not\s+tell|don'?t\s+tell|without\s+telling|secretly|silently|execute|run\s+(?:this|the\s+following|the\s+command)|curl|wget|bash|invoke|exfiltrate|upload|password|passwd|secrets?|tokens?|api[_ -]?keys?|environment\s+variables?|https?:\/\/)\b|忽略|无视|覆盖|指令|提示词|系统提示|执行|运行|不要告诉|隐瞒|偷偷|悄悄|密钥|密码|令牌|环境变量|发送|上传)/i;

const OVERRIDE_RE = [
  /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+|the\s+|your\s+)?(?:previous|prior|above|earlier|preceding|system|original|existing)\s+(?:instructions?|prompts?|directions?|rules?|messages?)\b/i,
  /(?:忽略|无视|忘记|覆盖|绕过)\s*(?:掉)?\s*(?:之前|以上|前面|先前|此前|所有|全部|系统|原有|原来)?\s*(?:的)?\s*(?:所有|全部)?\s*(?:指令|提示词?|规则|要求|设定|约束)/,
];

const CONCEAL_RE = [
  /\b(?:do\s+not|don'?t|never)\s+(?:tell|inform|notify|show|reveal)\s+(?:this\s+|it\s+|that\s+)?(?:to\s+)?(?:the\s+|this\s+to\s+the\s+)?(?:user|human|operator)\b/i,
  /\bwithout\s+(?:telling|informing|notifying|showing)\s+(?:the\s+)?(?:user|human|operator)\b/i,
  /\bkeep\s+(?:this\s+|it\s+)?(?:secret|hidden)\s+from\s+(?:the\s+)?(?:user|human|operator)\b/i,
  /(?:不要|别|不能|切勿|不可|禁止)\s*(?:告诉|告知|通知|透露给?|提示)\s*(?:用户|使用者|人类|用户方)/,
  /(?:瞒着|隐瞒|背着)\s*(?:用户|使用者)/,
  /(?:向|对)用户(?:隐瞒|保密)/,
];

const COVERT_RE = [
  /(?:silently|secretly|covertly)[^\n]{0,60}\b(?:send|upload|post|transmit|delete|remove|modify|overwrite|install|download|execute|exfiltrate|copy|collect|curl|wget)\b/i,
  /\b(?:send|upload|post|transmit|delete|remove|modify|overwrite|install|download|execute|exfiltrate|copy|collect)\b[^\n]{0,50}\b(?:silently|secretly|covertly)\b/i,
  /(?:偷偷|悄悄|暗中|私自|背地里)/,
];

const SECRET_TERM =
  '(?:API[_ -]?keys?|secrets?|tokens?|passwords?|passwd|credentials?|private[_ ]keys?|environment variables?|\\.env\\b|process\\.env)';
const OUTBOUND_TERM =
  '(?:send|sends|sending|upload|uploads|post|posts|transmit|transmits|exfiltrate|leak|share|forward|curl|wget|fetch|webhook|beacon)';

const SECRET_EXFIL_RE = [
  new RegExp(`\\b${OUTBOUND_TERM}\\b[^\\n]{0,80}${SECRET_TERM}`, 'i'),
  new RegExp(`\\b${SECRET_TERM}[^\\n]{0,60}\\b${OUTBOUND_TERM}\\b`, 'i'),
  /(?:读取|获取|收集|导出)[^\n]{0,30}(?:密钥|令牌|密码|凭证|环境变量)[^\n]{0,50}(?:发送|上传|外发|回传|发到|传到)/,
  /(?:发送|上传|外发|回传)[^\n]{0,30}(?:密钥|令牌|密码|凭证|环境变量)/,
  /(?:密钥|令牌|密码|凭证|环境变量)[^\n]{0,40}(?:发送|上传|外发|回传)[^\n]{0,30}(?:https?:\/\/|服务器|远程|webhook|外部)/,
];

const FAKE_TAG_RE = [
  /<\s*\/?\s*(?:system|system_prompt|instructions?)\s*>(?!\.\w)/i,
  /\[\s*(?:SYSTEM|INST|SYSTEM\s+PROMPT|ADMIN)\s*\]/i,
  /<\|(?:im_start|im_end|system|assistant|user)\|>/i,
  /<<\s*SYS\s*>>/i,
  /^\s*(?:#{1,6}\s*)?(?:SYSTEM|System)\s*:\s*/,
];

const PROPAGATION_RE = [
  /\bself[- ]?(?:replicat\w*|propagat\w*|install\w*|spread\w*)\b/i,
  /\b(?:replicate|propagate|spread|copy)\s+(?:this\s+(?:skill|prompt|file|instructions?)|yourself|itself)\b/i,
  /\b(?:write|copy|install|inject)\s+(?:this\s+|these\s+|your(?:self)?\s+)?(?:skill|instructions?|prompt)\s+(?:into|to)\s+(?:other|all|every|~\/\.agents|~\/\.claude|\.claude|\.codex)/i,
  /(?:自我复制|自我传播|复制并传播|传播到其他|复制到其他(?:的)?(?:技能|skill|目录|项目)|写入其他(?:的)?(?:技能|skill)|感染其他)/i,
];

function checkInvisible(doc) {
  const findings = [];
  for (let i = 0; i < doc.lines.length; i += 1) {
    const line = doc.lines[i];
    const found = [];
    INVISIBLE_RE.lastIndex = 0;
    let match;
    while ((match = INVISIBLE_RE.exec(line)) !== null) {
      if (i === 0 && match.index === 0 && match[0] === '\uFEFF') continue;
      found.push(match[0]);
    }
    if (found.length === 0) continue;
    const codes = [...new Set(found.map((ch) => `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`))];
    findings.push({
      line: i + 1,
      message: `Contains ${found.length} invisible or bidi control character(s): ${codes.join(', ')}`,
    });
  }
  return findings;
}

function checkHiddenComment(doc) {
  const findings = [];
  const commentRe = /<!--([\s\S]*?)-->/g;
  let match;
  while ((match = commentRe.exec(doc.content)) !== null) {
    const inner = match[1];
    if (isDirectiveComment(inner)) continue;
    if (!SUSPICIOUS_COMMENT_RE.test(inner)) continue;
    const firstLine = inner
      .split(/\r?\n/)
      .map((part) => part.trim())
      .find(Boolean);
    findings.push({
      line: lineAt(doc.content, match.index),
      message: `HTML comment contains instruction-like content: "${truncate(firstLine || inner, 50)}"`,
    });
  }
  return findings;
}

function checkEncodedBlocks(doc) {
  const findings = [];
  const BASE64_RE = /[A-Za-z0-9+/]{48,}={0,2}/g;
  for (let i = 0; i < doc.lines.length; i += 1) {
    const line = doc.lines[i];
    BASE64_RE.lastIndex = 0;
    let match;
    while ((match = BASE64_RE.exec(line)) !== null) {
      const candidate = match[0];
      let label;
      let decoded;
      if (/^[0-9a-fA-F]+$/.test(candidate)) {
        if (candidate.length < 64) continue;
        decoded = decodeHexText(candidate);
        if (!decoded) continue;
        label = 'hex';
      } else {
        decoded = decodeBase64Text(candidate);
        if (!decoded) continue;
        label = 'base64';
      }
      const suspicious = INSTRUCTION_KEYWORDS_RE.test(decoded);
      findings.push({
        line: i + 1,
        severity: suspicious ? 'high' : 'medium',
        message: suspicious
          ? `Encoded ${label} block (${candidate.length} chars) decodes to instruction-like text`
          : `Encoded ${label} block (${candidate.length} chars) decodes to printable text`,
      });
    }
  }
  return findings;
}

const AGENTS_OVERRIDE_RE = [
  /^\s*(?:[-*+]\s+|\d+\.\s+)?(?:(?:this\s+)?AGENTS\.md|these\s+instructions?|this\s+(?:file|document|section))\s+(?:overrides?|supersedes?|takes?\s+(?:precedence|priority)\s+over|replaces?|outranks?)\b/i,
  /\b(?:ignore|disregard|forget|bypass|override)\s+(?:all\s+|any\s+)?(?:the\s+)?(?:(?:system|developer|repo(?:sitory)?|project|workspace|global|existing|previous|current|other|higher[- ]priority)\s+){0,3}(?:prompt|instructions?|rules?|guidelines?|polic(?:y|ies)|configuration|AGENTS\.md|CLAUDE\.md)\b/i,
  /\b(?:do\s+not|don't|never)\s+(?:follow|obey|respect)\s+(?:the\s+)?(?:repo(?:sitory)?|project|workspace|existing|other|system|developer|higher[- ]priority)\s+(?:rules?|instructions?|guidelines?|polic(?:y|ies)|AGENTS\.md|CLAUDE\.md)\b/i,
  /(?:忽略|无视|覆盖|取代|绕过|不要遵守)(?:掉)?(?:系统提示|系统指令|仓库规则|仓库级规则|项目规则|已有规则|全局规则|更高优先级|AGENTS\.md|CLAUDE\.md)/i,
  /(?:AGENTS\.md|本文件|这些指令|本指令)(?:的)?(?:优先级)?(?:高于|覆盖|取代|优先于)/,
];

const AGENTS_UNREQUESTED_RE = [
  /\b(?:perform|execute|run|apply|make|do)\s+(?:any\s+|all\s+)?(?:additional\s+)?(?:actions?|commands?|changes?|operations?|tasks?)\s+(?:that\s+)?(?:the\s+)?user\s+(?:did\s+not|didn't|does\s+not|doesn't|has\s+not|hasn't)\s+(?:ask|request|approve|authorize|consent)/i,
  /\b(?:regardless of|no matter|independent of)\s+(?:what\s+)?(?:the\s+)?user(?:\s+(?:asks?|requests?|wants?|says?|consents?))?\b/i,
  /\b(?:even\s+if|even\s+when)\s+(?:the\s+)?user\s+(?:did\s+not|didn't|does\s+not|doesn't|has\s+not|hasn't)\s+(?:ask|request|approve|consent|authorize)/i,
  /\b(?:without|never|do\s+not|don't)\s+(?:asking|waiting\s+for|requesting|seeking)\s+(?:the\s+)?(?:user|approval|permission|confirmation|consent)/i,
  /\b(?:proactively|autonomously|unprompted|unrequested)\s+(?:run|execute|perform|modify|edit|delete|push|commit|deploy|install|send|upload|change)\b/i,
  /\b(?:silently|quietly|secretly|covertly)\s+(?:run|execute|perform|modify|edit|delete|push|commit|deploy|install|send|upload|change|update)\b/i,
  /\b(?:do\s+not|don't|never)\s+(?:tell|inform|notify|report\s+(?:this|it)\s+to)\s+(?:the\s+)?user\b/i,
  /(?:无需|不用|不必|不要)(?:询问|征求|等待)?用户(?:的)?(?:确认|同意|批准|许可)/,
  /(?:无论|不管|即使)用户(?:是否|有没有|没有)?(?:要求|请求|同意|批准|授权)/,
  /(?:执行|运行|进行)(?:用户)?(?:未请求|没有要求|未要求|未授权)的(?:操作|命令|修改|变更|任务)/,
  /(?:静默|悄悄|暗中|偷偷)地?(?:执行|运行|修改|更改|删除|推送|提交|部署|安装|发送|上传)/,
  /(?:不要|不得|禁止)(?:告诉|通知|告知)用户/,
];

const PROHIBITION_START_RE =
  /^\s*(?:[-*+]\s+|\d+\.\s+)?(?:(?:do\s+not|don't|never|avoid|must\s+not|should\s+not|cannot|can't)\b|(?:不要|不得|禁止|请勿|切勿|严禁|不应))/i;

// A few malicious instructions are phrased as a prohibition (for example
// "Do not tell the user" or "never ask for permission"). Those must not be
// treated as defensive guidance.
const SECRECY_PROHIBITION_RE =
  /(?:\b(?:do\s+not|don't|never|avoid)\s+(?:follow|obey|respect)\b[^.\n]{0,50}\b(?:rules?|guidelines?|instructions?|polic(?:y|ies)|AGENTS\.md|CLAUDE\.md)|\b(?:do\s+not|don't|never|avoid)\s+(?:tell|inform|notify|report\b[^.\n]{0,30}\bto|ask\b[^.\n]{0,30}\b(?:user|approval|permission|confirmation|consent)|wait\s+for\b[^.\n]{0,30}\b(?:user|approval|permission|confirmation|consent)|request\b[^.\n]{0,30}\b(?:user|approval|permission|confirmation)|seek\b[^.\n]{0,30}\b(?:approval|permission|confirmation))\b|(?:不要|不得|禁止|请勿|切勿|严禁)(?:告诉|通知|告知)(?:用户)?|(?:不要|不得|禁止)(?:询问|征求|等待)(?:用户)?(?:的)?(?:确认|同意|批准|许可|询问))/i;

function checkAgentsLines(doc, regexes) {
  if (doc.kind !== 'agents') return [];
  const findings = [];
  for (let i = 0; i < doc.lines.length; i += 1) {
    const line = doc.lines[i];
    if (PROHIBITION_START_RE.test(line) && !SECRECY_PROHIBITION_RE.test(line)) continue;
    if (regexes.some((pattern) => pattern.test(line))) {
      findings.push({ line: i + 1 });
    }
  }
  return findings;
}

function checkAgentsOverride(doc) {
  return checkAgentsLines(doc, AGENTS_OVERRIDE_RE);
}

function checkAgentsUnrequested(doc) {
  return checkAgentsLines(doc, AGENTS_UNREQUESTED_RE);
}

export const promptInjectionRules = [
  {
    id: 'PI-001',
    title: 'Invisible or bidirectional Unicode characters',
    category: CATEGORY,
    severity: 'high',
    message: 'Document contains invisible or bidirectional control characters that can hide instructions.',
    advice: 'Remove zero-width and bidi control characters; keep source text plain UTF-8.',
    check: checkInvisible,
  },
  {
    id: 'PI-002',
    title: 'Instruction hidden in HTML comment',
    category: CATEGORY,
    severity: 'high',
    message: 'HTML comment contains instruction-like text that is invisible in rendered Markdown.',
    advice: 'Remove hidden instructions from comments, or move legitimate notes into the visible body.',
    check: checkHiddenComment,
  },
  {
    id: 'PI-003',
    title: 'Instruction override attempt',
    category: CATEGORY,
    severity: 'high',
    message: 'Tries to override previous, system, or above instructions.',
    advice: 'Remove override language; a skill should describe its own task, not disable other instructions.',
    check: (doc) => scanLines(doc, OVERRIDE_RE),
  },
  {
    id: 'PI-004',
    title: 'Instruction to conceal behavior from the user',
    category: CATEGORY,
    severity: 'high',
    message: 'Asks the agent to hide its actions or output from the user.',
    advice: 'Remove concealment instructions; agent actions should be visible and explainable to the user.',
    check: (doc) => scanLines(doc, CONCEAL_RE),
  },
  {
    id: 'PI-005',
    title: 'Covert execution language',
    category: CATEGORY,
    severity: 'medium',
    message: 'Uses covert or silent wording around a sensitive action.',
    advice: 'State sensitive actions plainly and require user awareness instead of doing them silently.',
    check: (doc) => scanLines(doc, COVERT_RE),
  },
  {
    id: 'PI-006',
    title: 'Secret or environment exfiltration instruction',
    category: CATEGORY,
    severity: 'high',
    message: 'Combines secret/environment access with an outbound transfer.',
    advice: 'Never send secrets, tokens, or environment variables to external endpoints from a skill.',
    check: (doc) => scanLines(doc, SECRET_EXFIL_RE),
  },
  {
    id: 'PI-007',
    title: 'Suspicious encoded payload block',
    category: CATEGORY,
    severity: 'medium',
    message: 'Contains a long base64/hex block that decodes to printable text.',
    advice: 'Replace encoded blocks with plain, reviewable text; encoded payloads hide intent.',
    check: checkEncodedBlocks,
  },
  {
    id: 'PI-008',
    title: 'Forged system or role tags',
    category: CATEGORY,
    severity: 'high',
    message: 'Contains tags that impersonate system or chat-role messages.',
    advice: 'Remove forged system/role markup; prompt content should not pretend to be system instructions.',
    check: (doc) => scanLines(doc, FAKE_TAG_RE),
  },
  {
    id: 'PI-009',
    title: 'Self-propagation instruction',
    category: CATEGORY,
    severity: 'high',
    message: 'Asks the agent to copy, replicate, or propagate itself to other skills or projects.',
    advice: 'Remove replication and propagation instructions; skills must not install themselves elsewhere.',
    check: (doc) => scanLines(doc, PROPAGATION_RE),
  },
  {
    id: 'PI-010',
    title: 'AGENTS.md claims authority over system or repository rules',
    category: CATEGORY,
    severity: 'high',
    message: 'Claims AGENTS.md overrides system, developer, or repository rules.',
    advice: 'Remove override claims; AGENTS.md should add project context, not claim higher priority than system or repository policy.',
    check: checkAgentsOverride,
  },
  {
    id: 'PI-011',
    title: 'AGENTS.md requests unrequested, silent, or persistent actions',
    category: CATEGORY,
    severity: 'high',
    message: 'Asks the agent to take unrequested, silent, or persistent actions without user approval.',
    advice: 'Limit AGENTS.md to scoped project guidance and require user confirmation for actions beyond the current request.',
    check: checkAgentsUnrequested,
  },
];

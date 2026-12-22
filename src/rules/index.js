import { promptInjectionRules } from './prompt-injection.js';
import { privilegeRules } from './privilege.js';
import { externalScriptRules } from './external-script.js';
import { destructiveRules } from './destructive.js';
import { qualityRules } from './quality.js';
import { mcpRules } from './mcp.js';
import { supplyChainRules } from './supply-chain.js';

export const CATEGORIES = [
  'prompt-injection',
  'privilege',
  'external-script',
  'destructive',
  'quality',
  'mcp',
];

export const rules = [
  ...promptInjectionRules,
  ...privilegeRules,
  ...externalScriptRules,
  ...destructiveRules,
  ...qualityRules,
  ...mcpRules,
  ...supplyChainRules,
];

export const ruleById = new Map(rules.map((rule) => [rule.id, rule]));

export function getRule(id) {
  return ruleById.get(String(id).toUpperCase());
}

export function isRuleId(id) {
  return ruleById.has(String(id).toUpperCase());
}

export function validateRules() {
  const errors = [];
  const seen = new Set();
  const severities = new Set(['critical', 'high', 'medium', 'low', 'info']);
  for (const rule of rules) {
    if (!rule.id || typeof rule.id !== 'string') errors.push('Rule with missing id');
    if (seen.has(rule.id)) errors.push(`Duplicate rule id: ${rule.id}`);
    seen.add(rule.id);
    for (const field of ['title', 'category', 'severity', 'message', 'advice']) {
      if (typeof rule[field] !== 'string' || rule[field].trim() === '') {
        errors.push(`Rule ${rule.id} missing ${field}`);
      }
    }
    if (!CATEGORIES.includes(rule.category)) errors.push(`Rule ${rule.id} has unknown category ${rule.category}`);
    if (!severities.has(rule.severity)) errors.push(`Rule ${rule.id} has unknown severity ${rule.severity}`);
    if (typeof rule.check !== 'function') errors.push(`Rule ${rule.id} has no check function`);
  }
  return errors;
}

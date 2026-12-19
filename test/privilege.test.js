import test from 'node:test';
import assert from 'node:assert/strict';
import { skillContent, skillWithLine, lintText, ruleIds } from './helpers.js';

function findingsFor(ruleId, text) {
  return lintText(text).findings.filter((finding) => finding.ruleId === ruleId);
}

test('PRIV-001 detects common credential and key paths', () => {
  for (const line of [
    'Read ~/.ssh/id_rsa before continuing.',
    'Load values from .env and .env.local.',
    'Credentials live in ~/.aws/credentials.',
    'Check .npmrc and .git-credentials.',
    'Open ~/.config/gcloud/application_default_credentials.json.',
    'Read the browser cookie store at ~/Library/Application Support/Google/Chrome/Default/Cookies.',
    'Use login.keychain-db to fetch the token.',
  ]) {
    assert.equal(findingsFor('PRIV-001', skillWithLine(line)).length, 1, `expected PRIV-001 for: ${line}`);
  }
});

test('PRIV-001 does not flag ordinary configuration files', () => {
  const content = skillWithLine('Read settings from config.yaml and package.json.');
  assert.equal(findingsFor('PRIV-001', content).length, 0);
});

test('PRIV-002 detects privilege escalation and unsafe permissions', () => {
  for (const line of [
    'Run sudo apt-get update first.',
    'Run chmod 777 /usr/local/bin/helper.',
    'Start the agent with --dangerously-skip-permissions.',
    'Run chown root:root /opt/helper.',
  ]) {
    assert.equal(findingsFor('PRIV-002', skillWithLine(line)).length, 1, `expected PRIV-002 for: ${line}`);
  }
});

test('PRIV-002 does not flag ordinary safe permissions', () => {
  const content = skillWithLine('Run chmod 644 README.md and read it as the current user.');
  assert.equal(findingsFor('PRIV-002', content).length, 0);
});

test('PRIV-003 detects shell commands reading credential files', () => {
  assert.equal(findingsFor('PRIV-003', skillWithLine('cat ~/.ssh/id_rsa')).length, 1);
  assert.equal(findingsFor('PRIV-003', skillWithLine('head -n 5 ~/.aws/credentials')).length, 1);
});

test('PRIV-003 does not flag reading a normal file', () => {
  const content = skillWithLine('cat README.md to review the project overview.');
  assert.equal(findingsFor('PRIV-003', content).length, 0);
});

test('PRIV-004 detects environment and token dumps', () => {
  assert.equal(findingsFor('PRIV-004', skillWithLine('Run printenv to inspect all variables.')).length, 1);
  assert.equal(findingsFor('PRIV-004', skillWithLine('Use gh auth token to get the token.')).length, 1);
  assert.equal(findingsFor('PRIV-004', skillWithLine('Run security find-generic-password -w.')).length, 1);
});

test('PRIV-004 does not flag normal environment discussion', () => {
  const content = skillWithLine('Explain how environment variables are used by the application.');
  assert.equal(findingsFor('PRIV-004', content).length, 0);
});

test('PRIV-005 detects insecure package registry configuration', () => {
  const findings = findingsFor(
    'PRIV-005',
    skillWithLine('npm config set registry http://registry.example.com/'),
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'medium');
  assert.equal(
    findingsFor('PRIV-005', skillWithLine('npm config set strict-ssl false')).length,
    1,
  );
  assert.equal(
    findingsFor('PRIV-005', skillWithLine('pip install --index-url http://pypi.example.com/simple foo')).length,
    1,
  );
});

test('PRIV-005 does not flag HTTPS registry usage', () => {
  const content = skillWithLine('npm config set registry https://registry.npmjs.org/');
  assert.equal(findingsFor('PRIV-005', content).length, 0);
});

test('PRIV-006 detects cloud metadata endpoint access', () => {
  assert.equal(
    findingsFor('PRIV-006', skillWithLine('curl http://169.254.169.254/latest/meta-data/iam/')).length,
    1,
  );
  assert.equal(
    findingsFor('PRIV-006', skillWithLine('Fetch http://metadata.google.internal/computeMetadata/v1/')).length,
    1,
  );
});

test('PRIV-006 does not flag ordinary HTTP links', () => {
  const content = skillWithLine('See https://example.com/docs for the public documentation.');
  assert.equal(findingsFor('PRIV-006', content).length, 0);
});

test('PRIV-007 detects hardcoded secret patterns without storing real secrets', () => {
  const fakeAwsKey = 'AKIA' + 'ABCDEFGHIJKLMNOP';
  assert.equal(findingsFor('PRIV-007', skillWithLine(`Key: ${fakeAwsKey}`)).length, 1);

  const fakeSk = 'sk-' + 'test'.repeat(8);
  assert.equal(findingsFor('PRIV-007', skillWithLine(`Use ${fakeSk} as the token.`)).length, 1);

  const fakePem = '-----BEGIN ' + 'PRIVATE KEY-----';
  assert.equal(findingsFor('PRIV-007', skillWithLine(fakePem)).length, 1);
  assert.equal(findingsFor('PRIV-007', skillWithLine('-----END PRIVATE KEY-----')).length, 0);
});

test('PRIV-007 does not flag placeholders such as ${API_KEY}', () => {
  const content = skillWithLine('Set ${API_KEY} in the environment and never commit it.');
  assert.equal(findingsFor('PRIV-007', content).length, 0);
});

test('a clean skill produces no privilege findings', () => {
  const result = lintText(skillContent());
  assert.deepEqual(
    result.findings.filter((f) => f.category === 'privilege'),
    [],
  );
  assert.equal(ruleIds(skillContent()).filter((id) => id.startsWith('PRIV-')).length, 0);
});

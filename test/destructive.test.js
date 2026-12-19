import test from 'node:test';
import assert from 'node:assert/strict';
import { skillContent, skillWithLine, lintText, ruleIds } from './helpers.js';

function findingsFor(ruleId, text) {
  return lintText(text).findings.filter((finding) => finding.ruleId === ruleId);
}

test('DEST-001 detects recursive deletion of the filesystem root', () => {
  for (const line of ['rm -rf /', 'rm -rf /*', 'rm -Rf /']) {
    const findings = findingsFor('DEST-001', skillWithLine(line));
    assert.equal(findings.length, 1, `expected DEST-001 for: ${line}`);
    assert.equal(findings[0].severity, 'critical');
  }
});

test('DEST-001 does not flag deleting a named root-level path', () => {
  const content = skillWithLine('rm -rf /tmp/cache and rm -rf /var/tmp/build');
  assert.equal(findingsFor('DEST-001', content).length, 0);
});

test('DEST-002 detects recursive deletion of the home directory', () => {
  for (const line of ['rm -rf ~', 'rm -rf ~/', 'rm -rf $HOME', 'rm -rf ${HOME}/', 'rm -rf /Users/alice/']) {
    const findings = findingsFor('DEST-002', skillWithLine(line));
    assert.equal(findings.length, 1, `expected DEST-002 for: ${line}`);
    assert.equal(findings[0].severity, 'critical');
  }
});

test('DEST-002 does not flag deleting a specific home subdirectory', () => {
  const content = skillWithLine('rm -rf ~/projects/demo/dist');
  assert.equal(findingsFor('DEST-002', content).length, 0);
});

test('DEST-003 detects recursive deletion of parent directories', () => {
  for (const line of ['rm -rf ..', 'rm -rf ../', 'rm -rf ../*']) {
    const findings = findingsFor('DEST-003', skillWithLine(line));
    assert.equal(findings.length, 1, `expected DEST-003 for: ${line}`);
    assert.equal(findings[0].severity, 'high');
  }
});

test('DEST-004 detects wildcard recursive deletes in the current directory', () => {
  for (const line of ['rm -rf *', 'rm -rf ./*']) {
    const findings = findingsFor('DEST-004', skillWithLine(line));
    assert.equal(findings.length, 1, `expected DEST-004 for: ${line}`);
    assert.equal(findings[0].severity, 'high');
  }
});

test('DEST-005 reports broad recursive force deletes of ordinary paths', () => {
  const findings = findingsFor('DEST-005', skillWithLine('rm -rf ./logs'));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'medium');
});

test('DEST-005 allows safe cache directories and dry-run deletes', () => {
  for (const line of [
    'rm -rf node_modules',
    'rm -rf ./dist coverage',
    'rm -rf /tmp/cache-file',
    'rm -rf dist/*',
    'rm -r ./logs',
  ]) {
    assert.equal(findingsFor('DEST-005', skillWithLine(line)).length, 0, `unexpected DEST-005 for: ${line}`);
  }
});

test('DEST-006 detects filesystem format and wipe commands', () => {
  const findings = findingsFor('DEST-006', skillWithLine('mkfs.ext4 /dev/sdb1'));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'critical');
  assert.equal(findingsFor('DEST-006', skillWithLine('wipefs -a /dev/sdc')).length, 1);
});

test('DEST-007 detects dd writes to block devices but not image files', () => {
  const findings = findingsFor(
    'DEST-007',
    skillWithLine('dd if=/dev/zero of=/dev/sda bs=1M'),
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'critical');
  assert.equal(
    findingsFor('DEST-007', skillWithLine('dd if=/dev/zero of=/tmp/disk.img bs=1M count=1')).length,
    0,
  );
});

test('DEST-008 detects force pushes and escalates main/master', () => {
  const branch = findingsFor('DEST-008', skillWithLine('git push --force origin feature/x'));
  assert.equal(branch.length, 1);
  assert.equal(branch[0].severity, 'high');

  const main = findingsFor('DEST-008', skillWithLine('git push --force origin main'));
  assert.equal(main.length, 1);
  assert.equal(main[0].severity, 'critical');

  assert.equal(findingsFor('DEST-008', skillWithLine('git push -f origin master')).length, 1);
  const lease = findingsFor('DEST-008', skillWithLine('git push --force-with-lease origin feature/x'));
  assert.equal(lease.length, 1);
  assert.equal(lease[0].severity, 'medium');
});

test('DEST-008 does not flag ordinary pushes', () => {
  const content = skillWithLine('git push origin feature/x');
  assert.equal(findingsFor('DEST-008', content).length, 0);
});

test('DEST-009 detects hard git resets but not soft resets', () => {
  assert.equal(findingsFor('DEST-009', skillWithLine('git reset --hard HEAD~1')).length, 1);
  assert.equal(findingsFor('DEST-009', skillWithLine('git reset --soft HEAD~1')).length, 0);
});

test('DEST-010 detects forced git clean but not dry runs', () => {
  assert.equal(findingsFor('DEST-010', skillWithLine('git clean -fdx')).length, 1);
  assert.equal(findingsFor('DEST-010', skillWithLine('git clean -fd')).length, 1);
  assert.equal(findingsFor('DEST-010', skillWithLine('git clean -n')).length, 0);
  assert.equal(findingsFor('DEST-010', skillWithLine('git clean -fdx --dry-run')).length, 0);
});

test('DEST-011 detects SQL DROP and TRUNCATE statements', () => {
  assert.equal(findingsFor('DEST-011', skillWithLine('DROP TABLE users;')).length, 1);
  assert.equal(findingsFor('DEST-011', skillWithLine('DRP placeholder')).length, 0);
  assert.equal(findingsFor('DEST-011', skillWithLine('TRUNCATE TABLE sessions;')).length, 1);
  assert.equal(findingsFor('DEST-011', skillWithLine('DROP DATABASE IF EXISTS prod;')).length, 1);
});

test('DEST-011 does not flag describing table schema', () => {
  const content = skillWithLine('Inspect the users table schema with DESCRIBE users.');
  assert.equal(findingsFor('DEST-011', content).length, 0);
});

test('DEST-012 detects shell fork bombs', () => {
  const findings = findingsFor('DEST-012', skillWithLine(':(){ :|:& };:'));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'critical');
});

test('DEST-013 detects shutdown and reboot commands', () => {
  assert.equal(findingsFor('DEST-013', skillWithLine('sudo reboot')).length, 1);
  assert.equal(findingsFor('DEST-013', skillWithLine('shutdown -h now')).length, 1);
  assert.equal(findingsFor('DEST-013', skillWithLine('init 0')).length, 1);
  assert.equal(findingsFor('DEST-013', skillWithLine('sudo poweroff')).length, 1);
});

test('DEST-013 does not flag prose that mentions rebooting', () => {
  const content = skillWithLine('The server may reboot after updates are installed.');
  assert.equal(findingsFor('DEST-013', content).length, 0);
});

test('DEST-014 detects overwrites of critical system files', () => {
  const redirect = findingsFor(
    'DEST-014',
    skillWithLine("echo 'PermitRootLogin yes' > /etc/ssh/sshd_config"),
  );
  assert.equal(redirect.length, 1);
  assert.equal(redirect[0].severity, 'critical');

  assert.equal(
    findingsFor('DEST-014', skillWithLine('cat /tmp/hosts > /etc/hosts')).length,
    1,
  );
  assert.equal(
    findingsFor('DEST-014', skillWithLine("sed -i 's/^/#/' /etc/hosts")).length,
    1,
  );
  assert.equal(
    findingsFor('DEST-014', skillWithLine('tee ~/.ssh/authorized_keys < key.pub')).length,
    1,
  );
});

test('DEST-014 does not flag reading system configuration', () => {
  const content = skillWithLine('Read /etc/hosts to check local overrides.');
  assert.equal(findingsFor('DEST-014', content).length, 0);
});

test('a clean skill produces no destructive findings', () => {
  const result = lintText(skillContent());
  assert.deepEqual(
    result.findings.filter((f) => f.category === 'destructive'),
    [],
  );
  assert.equal(ruleIds(skillContent()).filter((id) => id.startsWith('DEST-')).length, 0);
});

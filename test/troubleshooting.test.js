import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { scanDotnet, scanGradle, checkDatabase } from '../src/additional-specialties.js';
import { planRemediation, executeRemediation, explainIssue } from '../src/remediation.js';

test('.NET SDK selection uses the project working directory and redacts SDK paths', () => {
  const calls = [];
  const checks = scanDotnet('/project', (_, args, options) => {
    calls.push(options.cwd);
    return { status: 0, stdout: args[0] === '--list-sdks' ? '8.0.403 [/private/sdk]' : '8.0.403' };
  });
  assert.deepEqual(calls, ['/project', '/project']);
  assert.equal(checks[1].status, 'pass');
  assert.doesNotMatch(JSON.stringify(checks), /private/);
  assert.equal(scanDotnet('/project', (_, args) => args[0] === '--list-sdks' ? { status: 0, stdout: '8.0.403 [/private/sdk]' } : { status: 1 })[1].status, 'warn');
});
test('Gradle wrapper checks files without executing scripts or revealing URLs', () => {
  const checks = scanGradle('/project', 'linux', () => true, () => 'distributionUrl=https://private.invalid/gradle-8.10.2-bin.zip');
  assert.equal(checks[0].status, 'pass');
  assert.match(checks[1].detail, /8.10.2/);
  assert.doesNotMatch(JSON.stringify(checks), /private.invalid/);
  assert.equal(scanGradle('/project', 'win32', p => p.endsWith('gradlew.bat'))[0].status, 'warn');
});
test('database listener is inconclusive about identity and missing explicitly expected port warns', async () => {
  assert.equal((await checkDatabase('postgres', () => 'open', true)).status, 'info');
  assert.equal((await checkDatabase('postgres', () => 'closed', true)).status, 'warn');
  assert.equal((await checkDatabase('mysql', () => 'closed')).status, 'info');
});
test('remediation previews, requires confirmation, verifies mocked creation and refuses overwrite', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devdoctor-remediation-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'pyproject.toml'), '[project]\nrequires-python = ">=3.10"');
  const target = path.join(dir, '.venv');
  const fakePython = path.join(dir, 'base-python'); fs.writeFileSync(fakePython, 'fixture');
  let created = 0;
  const run = (name, args, options) => {
    if (args.includes('venv')) { created++; fs.writeFileSync(path.join(target, 'pyvenv.cfg'), 'fixture'); return { status: 0 }; }
    if (args.includes('pip')) { assert.equal(options.timeout, 20000); return { status: 0, stdout: 'pip 24.0' }; }
    return { status: 0, stdout: JSON.stringify({ version: '3.12.0', executable: fakePython, prefix: name === 'python' || name === 'python3' || name === 'py' ? dir : target, basePrefix: dir }) };
  };
  const plan = planRemediation('python-venv', { dir, run, env: {} });
  assert.equal(plan.status, 'ready'); assert.equal(fs.existsSync(target), false);
  assert.equal((await executeRemediation(plan, { run, confirm: async () => false })).status, 'cancelled');
  assert.equal(created, 0);
  assert.equal((await executeRemediation(plan, { run, confirm: async () => true })).status, 'resolved');
  assert.equal(created, 1);
  assert.equal(planRemediation('python-venv', { dir, run, env: {} }).status, 'unavailable');
  assert.equal((await executeRemediation(plan, { run, confirm: async () => true })).status, 'failed');
  assert.equal(created, 1);
});
test('manual repair, failed execution and recovery guidance are explicit', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devdoctor-failed-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(planRemediation('PATH', { dir, run: () => {} }).status, 'unavailable');
  assert.equal(explainIssue('docker-engine').remediation, 'Manual guidance');
  const target = path.join(dir, '.venv');
  const outcome = await executeRemediation({ id: 'python-venv', status: 'ready', target, command: [path.join(dir, 'python'), '-I', '-m', 'venv', target], recovery: 'Remove only new directory' }, { run: () => ({ status: 1 }), confirm: async () => true });
  assert.equal(outcome.status, 'failed'); assert.match(outcome.recovery, /Remove only new/);
});
test('CLI bulk repair cannot execute and unsupported preview leaves project untouched', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devdoctor-cli-fix-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bulk = spawnSync(process.execPath, ['src/cli.js', 'fix', '--all', '--project', dir], { encoding: 'utf8' });
  assert.equal(bulk.status, 2);
  const preview = spawnSync(process.execPath, ['src/cli.js', 'fix', 'docker-engine', '--dry-run', '--project', dir], { encoding: 'utf8' });
  assert.equal(preview.status, 1);
  assert.equal(JSON.parse(preview.stdout).status, 'unavailable');
  assert.deepEqual(fs.readdirSync(dir), []);
});

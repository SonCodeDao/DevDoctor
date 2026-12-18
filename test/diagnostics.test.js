import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { checkTool, checkHome, checkPath, inspectProject, checkPort, probePort, scan, version } from '../src/diagnostics.js';
test('version from stderr is recognized', () => assert.equal(checkTool('java', [], '', () => ({ status: 0, stderr: 'java 21' })).detail, 'java 21'));
test('missing executable warns', () => assert.equal(checkTool('mvn', [], '', () => ({ error: { code: 'ENOENT' } })).status, 'warn'));
test('timeout warns', () => assert.equal(checkTool('git', [], '', () => ({ error: { code: 'ETIMEDOUT' } })).status, 'warn'));
test('command failures report actionable reasons', () => {
  for (const [response, expected] of [
    [{ error: { code: 'EACCES' } }, 'Permission denied'],
    [{ status: 3 }, 'code 3'],
    [{ signal: 'SIGTERM' }, 'SIGTERM'],
    [{ error: { code: 'EIO' } }, 'Could not execute'],
    [{ error: { code: 'ETIMEDOUT' } }, 'timed out'],
  ]) assert.ok(checkTool('git', [], '', () => response).detail.includes(expected));
});
test('PATH detects unset, relative, empty and unavailable entries without revealing paths', () => {
  assert.equal(checkPath({}, 'linux').status, 'warn');
  assert.equal(checkPath({ PATH: '/bin:/usr/bin' }, 'linux', () => true).status, 'pass');
  const check = checkPath({ PATH: '/bin:private::/secret' }, 'linux', p => p === '/bin');
  assert.equal(check.status, 'warn');
  assert.match(check.detail, /2 empty or relative; 1 unavailable/);
  assert.doesNotMatch(JSON.stringify(check), /private|secret/);
});
test('Windows PATH uses case-insensitive key and Windows path rules', () => {
  const check = checkPath({ Path: '"C:\\Program Files\\Git";D:\\tools' }, 'win32', p => ['C:\\Program Files\\Git', 'D:\\tools'].includes(p));
  assert.equal(check.status, 'pass');
});
test('unset home is informational', () => assert.equal(checkHome('JAVA_HOME', undefined, []).status, 'info'));
test('invalid home warns', () => assert.equal(checkHome('JAVA_HOME', '/jdk', ['bin/java'], () => false).status, 'warn'));
test('valid home passes', () => assert.equal(checkHome('JAVA_HOME', '/jdk', ['bin/java'], () => true).status, 'pass'));
test('a directory named like an executable cannot validate a home', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devdoctor-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'bin', 'java'), { recursive: true });
  assert.equal(checkHome('JAVA_HOME', root, ['bin/java']).status, 'warn');
  fs.writeFileSync(path.join(root, 'bin', 'java.exe'), '');
  assert.equal(checkHome('JAVA_HOME', root, ['bin/java.exe']).status, 'pass');
});
test('project marker detected', () => assert.match(inspectProject('/project', p => path.basename(p) === 'pom.xml').detail, /pom.xml/));
test('one open loopback warns', async () => assert.equal((await checkPort(8080, (_, host) => host === '::1' ? 'open' : 'closed')).status, 'warn'));
test('both refused passes', async () => assert.equal((await checkPort(8080, () => 'closed')).status, 'pass'));
test('inconclusive probe is not a pass', async () => assert.equal((await checkPort(8080, () => 'unknown')).status, 'info'));
test('real local listener is detected', async () => {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  try { assert.equal(await probePort(server.address().port, '127.0.0.1'), 'open'); }
  finally { await new Promise(resolve => server.close(resolve)); }
});
test('scan returns correct counts', async () => {
  const r = await scan({ env: {}, run: () => ({ status: 0, stdout: 'version' }), exists: () => false, probe: () => 'closed' });
  assert.deepEqual(r.summary, {pass: 6, warn: 1, info: 3});
  assert.equal(r.checks.find(check => check.id === 'PATH').status, 'warn');
});
test('invalid port exits 2', () => assert.equal(spawnSync(process.execPath, ['src/cli.js','scan','--port','0']).status, 2));
test('help exits 0', () => assert.equal(spawnSync(process.execPath, ['src/cli.js','--help']).status, 0));
test('CLI version uses package metadata', () => {
  const r = spawnSync(process.execPath, ['src/cli.js', '--version'], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), version);
});
test('missing project exits 2 with a concise diagnostic', () => {
  const r = spawnSync(process.execPath, ['src/cli.js', 'scan', '--project', 'missing-project-for-test'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /existing directory/);
});

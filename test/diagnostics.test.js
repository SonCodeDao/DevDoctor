import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkTool, checkHome, inspectProject, checkPort, probePort, scan } from '../src/diagnostics.js';
test('version from stderr is recognized', () => assert.equal(checkTool('java', [], '', () => ({ status: 0, stderr: 'java 21' })).detail, 'java 21'));
test('missing executable warns', () => assert.equal(checkTool('mvn', [], '', () => ({ error: { code: 'ENOENT' } })).status, 'warn'));
test('timeout warns', () => assert.equal(checkTool('git', [], '', () => ({ error: { code: 'ETIMEDOUT' } })).status, 'warn'));
test('unset home is informational', () => assert.equal(checkHome('JAVA_HOME', undefined, []).status, 'info'));
test('invalid home warns', () => assert.equal(checkHome('JAVA_HOME', '/jdk', ['bin/java'], () => false).status, 'warn'));
test('valid home passes', () => assert.equal(checkHome('JAVA_HOME', '/jdk', ['bin/java'], () => true).status, 'pass'));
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
  assert.deepEqual(r.summary, {pass: 6, warn: 0, info: 3});
});
test('invalid port exits 2', () => assert.equal(spawnSync(process.execPath, ['src/cli.js','scan','--port','0']).status, 2));
test('help exits 0', () => assert.equal(spawnSync(process.execPath, ['src/cli.js','--help']).status, 0));

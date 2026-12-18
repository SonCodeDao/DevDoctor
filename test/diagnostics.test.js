import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { checkTool, checkHome, checkJavaHome, checkMavenWrapper, checkPath, inspectProject, checkGitIdentity, checkPort, probePort, scan, version } from '../src/diagnostics.js';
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
  assert.match(check.hint, /empty\/relative entries 2, 3; unavailable entries 4/);
  assert.doesNotMatch(JSON.stringify(check), /private|secret/);
});
test('Windows PATH uses case-insensitive key and Windows path rules', () => {
  const check = checkPath({ Path: '"C:\\Program Files\\Git";D:\\tools' }, 'win32', p => ['C:\\Program Files\\Git', 'D:\\tools'].includes(p));
  assert.equal(check.status, 'pass');
  assert.equal(checkPath({ PATH: '\\rooted-but-not-drive-qualified' }, 'win32', () => true).status, 'warn');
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
test('JAVA_HOME requires a full JDK with platform-specific runtime and compiler files', () => {
  assert.equal(checkJavaHome(undefined, 'linux').status, 'info');
  assert.equal(checkJavaHome('/jdk', 'linux', p => path.basename(p) === 'java').status, 'warn');
  assert.equal(checkJavaHome('/jdk', 'linux', p => ['java', 'javac'].includes(path.basename(p))).status, 'pass');
  assert.equal(checkJavaHome('/jdk', 'win32', p => ['java.exe', 'javac.exe'].includes(path.basename(p))).status, 'pass');
  assert.equal(checkJavaHome('/jdk', 'win32', p => ['java', 'javac'].includes(path.basename(p))).status, 'warn');
});
test('Maven wrapper distinguishes absent, complete and incomplete platform files', () => {
  const root = path.resolve('project');
  const exists = files => p => files.includes(path.relative(root, p).split(path.sep).join('/'));
  const config = '.mvn/wrapper/maven-wrapper.properties';
  assert.equal(checkMavenWrapper(root, 'linux', exists([])).status, 'info');
  assert.equal(checkMavenWrapper(root, 'linux', exists(['mvnw', config])).status, 'pass');
  assert.equal(checkMavenWrapper(root, 'win32', exists(['mvnw.cmd', config])).status, 'pass');
  assert.match(checkMavenWrapper(root, 'win32', exists(['mvnw', config])).detail, /Missing mvnw\.cmd/);
  assert.match(checkMavenWrapper(root, 'linux', exists(['mvnw'])).detail, /maven-wrapper.properties/);
  assert.match(checkMavenWrapper(root, 'linux', exists([config])).detail, /Missing mvnw/);
});
test('project marker detected', () => assert.match(inspectProject('/project', p => path.basename(p) === 'pom.xml').detail, /pom.xml/));
test('Git commit identity is checked without exposing values or using a shell', () => {
  const dir = path.resolve('project with spaces');
  const calls = [];
  const check = checkGitIdentity(dir, (name, args) => {
    calls.push([name, ...args]);
    return { status: 0, stdout: args.at(-1) === 'user.email' ? 'private-value@example.invalid' : 'private-value' };
  }, () => true);
  assert.equal(check.status, 'pass');
  assert.doesNotMatch(JSON.stringify(check), /private-value/);
  assert.deepEqual(calls[0], ['git', '-C', dir, 'config', '--get', 'user.name']);
  assert.equal(checkGitIdentity(dir, () => ({ status: 1 }), () => true).status, 'warn');
  const invalidEmail = checkGitIdentity(dir, () => ({ status: 0, stdout: 'private-placeholder' }), () => true);
  assert.equal(invalidEmail.status, 'warn');
  assert.doesNotMatch(JSON.stringify(invalidEmail), /private-placeholder/);
  assert.equal(checkGitIdentity(dir, () => ({ status: 128 }), () => true).status, 'info');
  assert.equal(checkGitIdentity(dir, () => { throw new Error('Unexpected execution'); }, () => false).status, 'info');
});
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
  assert.deepEqual(r.summary, {pass: 2, warn: 1, info: 2});
  assert.deepEqual(r.profiles, ['general']);
  assert.equal(r.checks.find(check => check.id === 'PATH').status, 'warn');
});
test('repeated port selection deduplicates ports and preserves their checks', async () => {
  const probed = [];
  const r = await scan({ profile: 'general', env: {}, exists: () => false, run: () => ({ status: 0, stdout: 'git' }), ports: [3000, 8080, 3000], probe: (port, host) => {
    probed.push([port, host]);
    return port === 3000 ? 'open' : 'closed';
  } });
  assert.equal(probed.length, 4);
  assert.equal(r.checks.filter(check => check.id.startsWith('tcp:')).length, 2);
  assert.equal(r.checks.find(check => check.id === 'tcp:3000').status, 'warn');
  assert.equal(r.checks.find(check => check.id === 'tcp:8080').status, 'pass');
  await assert.rejects(scan({ ports: [0] }), /Ports must be/);
});
async function scanJava(responses, options = {}) {
  const calls = [];
  const report = await scan({
    profile: 'java', env: {}, exists: () => false, probe: () => 'closed', readProjectFile: () => undefined,
    run(name) {
      calls.push(name);
      return responses[name] || { status: 0, stdout: 'version' };
    },
    ...options,
  });
  return { checks: Object.fromEntries(report.checks.map(check => [check.id, check])), calls, profiles: report.profiles };
}

test('Java and Maven diagnostics compare major versions from full output without rerunning tools', async () => {
  const { checks, calls } = await scanJava({
    java: { status: 0, stderr: 'Picked up JAVA_TOOL_OPTIONS: -Xmx256m\nopenjdk version "21.0.5"' },
    javac: { status: 0, stdout: 'javac 21.0.4' },
    mvn: { status: 0, stdout: '\x1b[32mApache Maven 3.9.9\x1b[0m\nJava version: 17.0.12, vendor: Eclipse Adoptium, runtime: /private/jdk' },
  });
  assert.equal(checks['java-toolchain'].status, 'pass');
  assert.equal(checks.java.detail, 'openjdk version "21.0.5"');
  assert.equal(checks['maven-java'].status, 'warn');
  assert.match(checks['maven-java'].detail, /java 21; Maven Java 17/);
  assert.doesNotMatch(JSON.stringify(checks['maven-java']), /private/);
  assert.equal(calls.filter(name => name === 'mvn').length, 1);
  assert.equal(calls.filter(name => name === 'java').length, 1);
});

test('Java 8 legacy versions normalize correctly; mismatched compiler is warned', async () => {
  const { checks } = await scanJava({
    java: { status: 0, stderr: 'java version "1.8.0_402"' },
    javac: { status: 0, stdout: 'javac 17.0.1' },
    mvn: { status: 0, stdout: 'Apache Maven 3.8.8\nJava version: 1.8.0_402, vendor: Oracle' },
  });
  assert.equal(checks['java-toolchain'].status, 'warn');
  assert.match(checks['java-toolchain'].detail, /java 8; javac 17/);
  assert.equal(checks['maven-java'].status, 'pass');
});

test('missing tool or unrecognized versions leave comparisons inconclusive', async () => {
  const { checks } = await scanJava({
    java: { status: 0, stderr: 'openjdk 25-ea' },
    javac: { status: 0, stdout: 'unknown compiler banner' },
    mvn: { status: 1, stdout: 'Java version: 25' },
  });
  assert.equal(checks['java-toolchain'].status, 'info');
  assert.equal(checks['maven-java'].status, 'info');
  assert.equal(checks.mvn.status, 'warn');
});

test('scan identifies configured Maven home and recommends a complete wrapper if Maven is missing', async () => {
  const wrapperFiles = [process.platform === 'win32' ? 'mvnw.cmd' : 'mvnw', 'maven-wrapper.properties'];
  const { checks, calls } = await scanJava({ mvn: { error: { code: 'ENOENT' } } }, {
    env: { MAVEN_HOME: '/maven' },
    homeExists: p => path.basename(p) === (process.platform === 'win32' ? 'mvn.cmd' : 'mvn'),
    projectFileExists: p => wrapperFiles.includes(path.basename(p)),
  });
  assert.equal(checks.MAVEN_HOME.status, 'pass');
  assert.equal(checks['maven-wrapper'].status, 'pass');
  assert.match(checks.mvn.hint, /project Maven wrapper/);
  assert.ok(calls.every(name => !name.startsWith('mvnw')));
});
test('Java profile runs only Java, Maven and shared tools and evaluates project requirements', async () => {
  const { checks, calls } = await scanJava({
    java: { status: 0, stderr: 'openjdk version "17.0.1"' },
    javac: { status: 0, stdout: 'javac 17.0.1' },
    mvn: { status: 0, stdout: 'Apache Maven 3.9.9\nJava version: 17.0.1' },
  }, { profile: 'java', readPom: () => '<project><properties><maven.compiler.release>21</maven.compiler.release></properties></project>' });
  assert.deepEqual(calls, ['java', 'javac', 'mvn', 'git']);
  assert.equal(checks['maven-project-java'].status, 'warn');
  assert.match(checks['maven-project-java'].detail, /Java 21/);
  assert.equal(checks.node, undefined);
  assert.equal(checks.npm, undefined);
});
test('Node profile does not inspect or execute Java-related tools or files', async () => {
  const { checks, calls } = await scanJava({}, { profile: 'node', readPom: () => { throw new Error('Unexpected POM read'); } });
  assert.deepEqual(calls, ['git', 'node', 'npm']);
  assert.equal(checks.java, undefined);
  assert.equal(checks['maven-project-java'], undefined);
  assert.equal(checks['tcp:8080'].status, 'pass');
});
test('automatic profile selects relevant ecosystems, or general checks for unknown projects', async () => {
  for (const [markers, expected, selectedProfiles] of [
    [['pom.xml'], ['java', 'javac', 'mvn', 'git'], ['java']],
    [['package.json'], ['git', 'node', 'npm'], ['node']],
    [['build.gradle'], ['java', 'javac', 'git'], ['java', 'gradle']],
    [['pom.xml', 'package.json'], ['java', 'javac', 'mvn', 'git', 'node', 'npm'], ['java', 'node']],
    [['pyproject.toml', 'Dockerfile'], undefined, ['python', 'docker']],
    [[], ['git'], ['general']],
  ]) {
    const { calls, profiles } = await scanJava({}, { profile: 'auto', projectFileExists: p => markers.includes(path.basename(p)) });
    if (expected) assert.deepEqual(calls, expected);
    assert.deepEqual(profiles, selectedProfiles);
  }
});
test('invalid port exits 2', () => assert.equal(spawnSync(process.execPath, ['src/cli.js','scan','--port','0']).status, 2));
test('help exits 0', () => assert.equal(spawnSync(process.execPath, ['src/cli.js','--help']).status, 0));
test('invalid CLI profile exits 2', () => {
  const r = spawnSync(process.execPath, ['src/cli.js', 'scan', '--profile', 'unsupported'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Profile must be/);
});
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

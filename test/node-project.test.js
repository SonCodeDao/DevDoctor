import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { scanNodeProject } from '../src/node-project.js';

function inspect({ manifest, files = {}, versions = { node: 'v22.12.0', npm: '10.9.0' } } = {}) {
  const calls = [];
  const content = { ...files };
  if (manifest !== undefined) content['package.json'] = typeof manifest === 'string' ? manifest : JSON.stringify(manifest);
  const checks = scanNodeProject({
    dir: path.resolve('project'),
    exists: filename => Object.hasOwn(content, path.basename(filename)),
    read: filename => content[path.basename(filename)],
    run(name, args) {
      calls.push([name, ...args]);
      return versions[name] === undefined ? { error: { code: 'ENOENT' } } : { status: 0, stdout: versions[name] };
    },
  });
  return { checks: Object.fromEntries(checks.map(check => [check.id, check])), calls };
}

test('Node and npm engine ranges use SemVer and report separate results', () => {
  const { checks } = inspect({ manifest: { engines: { node: '^22.11.0 || >=24.10.0', npm: '>=11' } }, files: { 'package-lock.json': '' } });
  assert.equal(checks['node-engine'].status, 'pass');
  assert.equal(checks['npm-engine'].status, 'warn');
  assert.equal(checks['node-lockfiles'].status, 'pass');
});

test('declared pnpm version and lockfile select pnpm instead of npm', () => {
  const { checks, calls } = inspect({ manifest: { packageManager: 'pnpm@10.2.1+sha512.deadbeef' }, files: { 'pnpm-lock.yaml': '' }, versions: { node: 'v24.10.0', pnpm: '10.2.1' } });
  assert.deepEqual(calls, [['node', '--version'], ['pnpm', '--version']]);
  assert.equal(checks['node-package-manager'].status, 'pass');
  assert.equal(checks['node-lockfiles'].status, 'pass');
});

test('manager mismatch and mixed lockfiles produce actionable warnings', () => {
  const { checks } = inspect({ manifest: { packageManager: 'yarn@4.5.0' }, files: { 'yarn.lock': '', 'package-lock.json': '' }, versions: { node: 'v22.12.0', yarn: '4.2.0' } });
  assert.equal(checks['node-package-manager'].status, 'warn');
  assert.equal(checks['node-lockfiles'].status, 'warn');
  assert.match(checks['node-lockfiles'].detail, /yarn.lock/);
});

test('unknown packageManager value never becomes an executable and malformed JSON warns', () => {
  const unknown = inspect({ manifest: { packageManager: 'arbitrary-command@1.0.0' } });
  assert.deepEqual(unknown.calls, [['node', '--version']]);
  assert.equal(unknown.checks['node-package-manager'].status, 'info');
  const malformed = inspect({ manifest: '{"secret":"private-value",' });
  assert.equal(malformed.checks['node-project'].status, 'warn');
  assert.doesNotMatch(JSON.stringify(malformed.checks), /private-value/);
});

test('numeric Node version pin is compared, aliases are inconclusive', () => {
  const { checks } = inspect({ files: { '.nvmrc': '22\n', '.node-version': '22.12.0' } });
  assert.equal(checks['node-version-file'].status, 'pass');
  assert.equal(inspect({ files: { '.nvmrc': '20' } }).checks['node-version-file'].status, 'warn');
  assert.equal(inspect({ files: { '.nvmrc': 'lts/*' } }).checks['node-version-file'].status, 'info');
});

test('missing Node version command leaves a valid engine comparison inconclusive', () => {
  const { checks } = inspect({ manifest: { engines: { node: '>=22' } }, versions: { npm: '10.9.0' } });
  assert.equal(checks.node.status, 'warn');
  assert.equal(checks['node-engine'].status, 'info');
  assert.equal(inspect({ manifest: { engines: { node: 'arbitrary invalid range' } } }).checks['node-engine'].status, 'warn');
});

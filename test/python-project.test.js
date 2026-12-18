import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { scanPythonProject } from '../src/python-project.js';

function inspect({ files = {}, metadata = { version: '3.12.4', prefix: '/opt/python', basePrefix: '/opt/python' }, env = {}, platform = 'linux', missing = [], pip = true } = {}) {
  const calls = [];
  const checks = scanPythonProject({
    dir: path.resolve('project'), env, platform,
    exists: filename => Object.hasOwn(files, path.basename(filename)),
    read: filename => files[path.basename(filename)],
    run(name, args) {
      calls.push([name, ...args]);
      if (missing.includes(name)) return { error: { code: 'ENOENT' } };
      if (args.includes('-c')) return { status: 0, stdout: JSON.stringify(metadata) };
      if (args.includes('-m')) return pip ? { status: 0, stdout: `pip 24.1 from /private/location (python 3.12)` } : { status: 1 };
      return { status: 0, stdout: `${name} 1.0.0` };
    },
  });
  return { checks: Object.fromEntries(checks.map(check => [check.id, check])), calls };
}

test('Python requirement accepts a PEP 440 range and pip is checked with the same interpreter', () => {
  const { checks, calls } = inspect({ files: { 'pyproject.toml': '[project]\nrequires-python = ">=3.11,<3.13"\n' } });
  assert.equal(checks['python-requires'].status, 'pass');
  assert.equal(checks.pip.status, 'pass');
  assert.deepEqual(calls[1], ['python3', '-I', '-m', 'pip', '--version']);
  assert.doesNotMatch(JSON.stringify(checks), /private\/location|\/opt\/python/);
});

test('Python version mismatch, compatible release, and invalid specifiers are distinct', () => {
  assert.equal(inspect({ files: { 'pyproject.toml': '[project]\nrequires-python = ">=3.13"' } }).checks['python-requires'].status, 'warn');
  assert.equal(inspect({ files: { 'pyproject.toml': '[project]\nrequires-python = "~=3.12.0"' } }).checks['python-requires'].status, 'pass');
  assert.equal(inspect({ files: { 'pyproject.toml': '[project]\nrequires-python = "^3.12"' } }).checks['python-requires'].status, 'warn');
  assert.equal(inspect({ files: { 'pyproject.toml': '[project\nprivate = "secret"' } }).checks['python-requires'].status, 'warn');
});

test('Python fallback uses Windows py launcher and keeps pip bound to its interpreter', () => {
  const { checks, calls } = inspect({ platform: 'win32', missing: ['python'], metadata: { version: '3.12.4', prefix: 'C:\\Python', basePrefix: 'C:\\Python' } });
  assert.equal(checks.python.status, 'pass');
  assert.deepEqual(calls.at(-1), ['py', '-3', '-I', '-m', 'pip', '--version']);
});

test('missing Python produces one warning and no pip execution', () => {
  const { checks, calls } = inspect({ missing: ['python3', 'python'] });
  assert.equal(checks.python.status, 'warn');
  assert.equal(checks.pip.status, 'info');
  assert.ok(calls.every(call => !call.includes('-m')));
});

test('virtual environments, Conda, stale activation and local .venv are distinguished', () => {
  const metadata = { version: '3.12.4', prefix: '/env/venv', basePrefix: '/opt/python' };
  assert.equal(inspect({ metadata, env: { VIRTUAL_ENV: '/env/venv' } }).checks['python-venv'].status, 'pass');
  assert.equal(inspect({ metadata, env: { VIRTUAL_ENV: '/another/venv' } }).checks['python-venv'].status, 'warn');
  assert.equal(inspect({ metadata: { ...metadata, basePrefix: '/env/venv' }, env: { CONDA_PREFIX: '/env/venv' } }).checks['python-venv'].status, 'pass');
  assert.equal(inspect({ files: { 'pyvenv.cfg': '' } }).checks['python-venv'].status, 'warn');
  assert.equal(inspect().checks['python-venv'].status, 'info');
});

test('activated POSIX environments prefer python over the global python3 command', () => {
  const { checks, calls } = inspect({ metadata: { version: '3.12.4', prefix: '/env/venv', basePrefix: '/opt/python' }, env: { VIRTUAL_ENV: '/env/venv' } });
  assert.equal(calls[0][0], 'python');
  assert.equal(checks['python-venv'].status, 'pass');
});

test('uv-managed project does not treat unavailable pip as a required dependency and checks uv', () => {
  const { checks, calls } = inspect({ files: { 'uv.lock': '' }, pip: false });
  assert.equal(checks.pip.status, 'info');
  assert.equal(checks.uv.status, 'pass');
  assert.ok(calls.some(call => call[0] === 'uv'));
  assert.equal(inspect({ pip: false }).checks.pip.status, 'warn');
});

test('Python version file supports a minor or exact pin without inventing alias resolution', () => {
  assert.equal(inspect({ files: { '.python-version': '3.12\n' } }).checks['python-version-file'].status, 'pass');
  assert.equal(inspect({ files: { '.python-version': '3.12.1' } }).checks['python-version-file'].status, 'warn');
  assert.equal(inspect({ files: { '.python-version': 'system' } }).checks['python-version-file'].status, 'info');
});

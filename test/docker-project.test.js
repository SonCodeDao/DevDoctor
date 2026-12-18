import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { localDockerSocket, probeDockerEngine, scanDockerProject } from '../src/docker-project.js';

async function inspect({ env = {}, endpoint = 'unix:///var/run/docker.sock', state = 'reachable', files = [], noCli = false, noCompose = false, platform = 'linux' } = {}) {
  const calls = [], sockets = [];
  const checks = await scanDockerProject({
    dir: path.resolve('project'), env, platform,
    exists: filename => files.includes(path.basename(filename)),
    run(name, args) {
      calls.push([name, ...args]);
      if (noCli) return { error: { code: 'ENOENT' } };
      if (args[0] === 'context') return { status: 0, stdout: endpoint };
      if (args[0] === 'compose') return noCompose ? { status: 1 } : { status: 0, stdout: 'Docker Compose version v2.29.1' };
      return { status: 0, stdout: 'Docker version 27.0.1' };
    },
    async probe(socket) { sockets.push(socket); return state; },
  });
  return { checks: Object.fromEntries(checks.map(check => [check.id, check])), calls, sockets };
}

test('Docker profile checks CLI, Compose and the local engine endpoint', async () => {
  const { checks, sockets } = await inspect({ files: ['compose.yaml'] });
  assert.equal(checks.docker.status, 'pass');
  assert.equal(checks['docker-compose'].status, 'pass');
  assert.equal(checks['docker-engine'].status, 'pass');
  assert.deepEqual(sockets, ['/var/run/docker.sock']);
});

test('remote TCP and SSH contexts are never probed or exposed in findings', async () => {
  for (const endpoint of ['tcp://192.0.2.10:2376', 'ssh://private@example.invalid', 'npipe:////server/pipe/docker_engine']) {
    const { checks, sockets } = await inspect({ endpoint });
    assert.equal(checks['docker-engine'].status, 'info');
    assert.deepEqual(sockets, []);
    assert.doesNotMatch(JSON.stringify(checks), /192\.0\.2|example\.invalid|server\/pipe/);
  }
});

test('DOCKER_HOST is honored unless DOCKER_CONTEXT overrides it', async () => {
  assert.deepEqual((await inspect({ env: { DOCKER_HOST: 'unix:///custom.sock' } })).sockets, ['/custom.sock']);
  const overridden = await inspect({ env: { DOCKER_HOST: 'ssh://private@example.invalid', DOCKER_CONTEXT: 'local-context' } });
  assert.deepEqual(overridden.sockets, ['/var/run/docker.sock']);
  assert.deepEqual((await inspect({ env: { DOCKER_HOST: 'tcp://example.invalid:2375' } })).sockets, []);
});

test('named pipe paths are limited to local Windows pipes', async () => {
  assert.equal(localDockerSocket('npipe:////./pipe/docker_engine', 'win32'), '\\\\.\\pipe\\docker_engine');
  assert.equal(localDockerSocket('npipe:////remote/pipe/docker_engine', 'win32'), undefined);
  assert.equal(localDockerSocket('unix:///var/run/docker.sock', 'win32'), undefined);
  const { checks } = await inspect({ platform: 'win32', endpoint: 'npipe:////./pipe/docker_engine' });
  assert.equal(checks['docker-engine'].status, 'pass');
});

test('Docker unavailable and Compose optionality are reported without unnecessary probes', async () => {
  const missing = await inspect({ noCli: true });
  assert.equal(missing.checks.docker.status, 'warn');
  assert.equal(missing.checks['docker-engine'].status, 'info');
  assert.deepEqual(missing.sockets, []);
  assert.equal((await inspect({ noCompose: true })).checks['docker-compose'].status, 'info');
  assert.equal((await inspect({ noCompose: true, files: ['compose.yaml'] })).checks['docker-compose'].status, 'warn');
  assert.equal((await inspect({ state: 'permission' })).checks['docker-engine'].status, 'warn');
  assert.equal((await inspect({ state: 'unreachable' })).checks['docker-engine'].status, 'warn');
  assert.equal((await inspect({ state: 'unknown' })).checks['docker-engine'].status, 'info');
});

test('engine probe makes a read-only ping over a real local IPC socket', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'devdoctor-docker-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const socket = process.platform === 'win32' ? `\\\\.\\pipe\\devdoctor-${process.pid}-${Date.now()}` : path.join(directory, 'socket');
  const requests = [];
  const server = http.createServer((request, response) => {
    requests.push([request.method, request.url]);
    response.end('OK');
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(socket, resolve); });
  try {
    assert.equal(await probeDockerEngine(socket), 'reachable');
    assert.deepEqual(requests, [['GET', '/_ping']]);
  } finally { await new Promise(resolve => server.close(resolve)); }
  assert.equal(await probeDockerEngine(socket), 'unreachable');
});

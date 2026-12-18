import http from 'node:http';
import path from 'node:path';
import { commandFailure, commandOutput, finding } from './check-utils.js';

export const dockerMarkers = ['Dockerfile', 'compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml'];

export function localDockerSocket(endpoint, platform) {
  if (typeof endpoint !== 'string' || endpoint.includes('\0')) return undefined;
  if (platform !== 'win32' && /^unix:\/\/\/.+/.test(endpoint) && !/[\r\n]/.test(endpoint)) return endpoint.slice('unix://'.length);
  if (platform === 'win32') {
    const pipe = /^npipe:\/\/\/\/\.\/pipe\/([\w.-]+)$/i.exec(endpoint);
    if (pipe) return `\\\\.\\pipe\\${pipe[1]}`;
  }
  return undefined;
}

export function probeDockerEngine(socketPath) {
  if (typeof socketPath !== 'string' || !(socketPath.startsWith('/') || /^\\\\\.\\pipe\\[\w.-]+$/i.test(socketPath))) return Promise.resolve('unknown');
  return new Promise(resolve => {
    let request;
    let finished = false;
    const timer = setTimeout(() => finish('unknown'), 1500);
    function finish(state) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      request?.destroy();
      resolve(state);
    }
    try {
      request = http.request({ socketPath, path: '/_ping', method: 'GET', agent: false }, response => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', chunk => {
          body += chunk;
          if (body.length > 64) { response.destroy(); finish('unknown'); }
        });
        response.once('error', () => finish('unknown'));
        response.once('end', () => finish(response.statusCode === 200 && body.trim() === 'OK' ? 'reachable' : 'unknown'));
      });
      request.once('error', error => {
        if (['EACCES', 'EPERM'].includes(error.code)) finish('permission');
        else if (['ENOENT', 'ECONNREFUSED', 'EPIPE'].includes(error.code)) finish('unreachable');
        else finish('unknown');
      });
      request.end();
    } catch { finish('unknown'); }
  });
}

async function checkEngine({ env, run, platform, probe }) {
  const id = 'docker-engine';
  let endpoint;
  if (env.DOCKER_HOST && !env.DOCKER_CONTEXT) endpoint = env.DOCKER_HOST.trim();
  else {
    const context = run('docker', ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']);
    if (commandFailure(context)) return finding(id, 'info', 'Could not determine the selected Docker endpoint', 'Check docker context ls and Docker Desktop or Engine status.');
    endpoint = context.stdout?.trim();
  }
  const socket = localDockerSocket(endpoint, platform);
  if (!socket) return finding(id, 'info', 'Selected Docker endpoint is remote, unsupported, or unknown; skipped the connection probe', 'Check the intended Docker context manually.');
  const state = await probe(socket);
  if (state === 'reachable') return finding(id, 'pass', 'Local Docker Engine answered its ping endpoint');
  if (state === 'permission') return finding(id, 'warn', 'Permission denied accessing the local Docker Engine', 'Use the supported Docker installation and permission setup for your platform.');
  if (state === 'unreachable') return finding(id, 'warn', 'Local Docker Engine socket is not reachable', 'Start Docker Desktop or your local Docker Engine and verify the selected context.');
  return finding(id, 'info', 'Local Docker Engine probe was inconclusive', 'Verify Docker Engine status and the selected local context.');
}

export async function scanDockerProject({ dir, env, run, exists, platform = process.platform, probe = probeDockerEngine }) {
  const markers = dockerMarkers.filter(file => exists(path.join(dir, file)));
  const composeFiles = markers.filter(file => file !== 'Dockerfile');
  const checks = [finding('docker-project', 'info', markers.length ? `Detected ${markers.join(', ')}` : 'No Dockerfile or standard Compose file found')];
  const cli = run('docker', ['--version']);
  const failure = commandFailure(cli);
  if (failure) {
    checks.unshift(finding('docker', 'warn', failure, 'Install Docker Desktop or the Docker CLI and Engine as required by your project.'));
    checks.push(finding('docker-compose', 'info', 'Docker Compose could not be checked without a usable Docker CLI'));
    checks.push(finding('docker-engine', 'info', 'Docker Engine probe skipped because the CLI is unavailable'));
    return checks;
  }
  checks.unshift(finding('docker', 'pass', commandOutput(cli).split(/\r?\n/)[0].slice(0, 180) || 'Docker CLI available'));
  const compose = run('docker', ['compose', 'version']);
  const composeFailure = commandFailure(compose);
  checks.push(composeFailure ? finding('docker-compose', composeFiles.length ? 'warn' : 'info', 'Docker Compose version command failed', 'Install or enable the Docker Compose plugin if your project uses Compose.')
    : finding('docker-compose', 'pass', commandOutput(compose).split(/\r?\n/)[0].slice(0, 180) || 'Docker Compose available'));
  checks.push(await checkEngine({ env, run, platform, probe }));
  return checks;
}

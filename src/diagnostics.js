import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawnSync } from 'node:child_process';

const result = (id, status, detail, hint = '') => ({ id, status, detail, hint });
const definitions = [
  ['java', ['-version'], 'Install the JDK required by your project and verify PATH.'],
  ['mvn', ['-version'], 'Install Maven or use the project Maven wrapper if available.'],
  ['node', ['--version'], 'Install a supported Node.js LTS release.'],
  ['npm', ['--version'], 'Install npm with Node.js and verify PATH.'],
  ['git', ['--version'], 'Install Git and reopen your terminal.'],
];
export function runVersion(name, args) {
  // Names and arguments are fixed by definitions; never interpolate user input into a shell.
  const batch = process.platform === 'win32' && ['npm', 'mvn'].includes(name);
  return batch
    ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', name, ...args], { encoding: 'utf8', timeout: 4000, windowsHide: true })
    : spawnSync(name, args, { encoding: 'utf8', timeout: 4000, windowsHide: true });
}
export function checkTool(name, args, hint, run = runVersion) {
  const r = run(name, args);
  if (r.error?.code === 'ENOENT') return result(name, 'warn', 'Not found on PATH', hint);
  if (r.error || r.status !== 0) return result(name, 'warn', 'Version check failed or timed out', hint);
  const output = `${r.stdout || ''}\n${r.stderr || ''}`.replace(/\x1b\[[0-9;]*m/g, '').trim().split(/\r?\n/)[0];
  return result(name, 'pass', output.slice(0, 180) || 'Command available');
}
export function checkHome(id, value, candidates, exists = fs.existsSync) {
  if (!value) return result(id, 'info', 'Not set', `Set ${id} if your project requires it.`);
  const found = candidates.some(candidate => exists(path.join(value, candidate)));
  return found ? result(id, 'pass', 'Configured; expected file exists') : result(id, 'warn', 'Configured, but expected executable was not found', `Check ${id} points to the installation root.`);
}
export function inspectProject(dir, exists = fs.existsSync) {
  const markers = ['pom.xml', 'build.gradle', 'build.gradle.kts', 'package.json', 'mvnw', 'mvnw.cmd', '.git'];
  const found = markers.filter(name => exists(path.join(dir, name)));
  return result('project', 'info', found.length ? found.join(', ') : 'No supported project markers found', 'Markers indicate project type, not compatibility.');
}
export function probePort(port, host) {
  return new Promise(resolve => {
    const socket = net.createConnection({ port, host });
    let done = false;
    const finish = state => { if (done) return; done = true; socket.destroy(); resolve(state); };
    socket.setTimeout(800);
    socket.once('connect', () => finish('open'));
    socket.once('timeout', () => finish('unknown'));
    socket.once('error', err => finish(err.code === 'ECONNREFUSED' ? 'closed' : 'unknown'));
  });
}
export async function checkPort(port, probe = probePort) {
  const states = await Promise.all([probe(port, '127.0.0.1'), probe(port, '::1')]);
  const id = `tcp:${port}`;
  if (states.includes('open')) return result(id, 'warn', 'Local TCP listener detected', 'Check whether another service is using this port before starting your app.');
  if (states.every(s => s === 'closed')) return result(id, 'pass', 'No listener detected on IPv4/IPv6 loopback');
  return result(id, 'info', 'No listener confirmed; at least one probe was inconclusive');
}
export async function scan({ dir = process.cwd(), port = 8080, env = process.env, run = runVersion, exists = fs.existsSync, probe = probePort } = {}) {
  const checks = definitions.map(([name, args, hint]) => checkTool(name, args, hint, run));
  checks.push(checkHome('JAVA_HOME', env.JAVA_HOME, ['bin/java', 'bin/java.exe'], exists));
  checks.push(checkHome('CATALINA_HOME', env.CATALINA_HOME, ['bin/startup.sh', 'bin/startup.bat'], exists));
  checks.push(inspectProject(dir, exists), await checkPort(port, probe));
  const summary = { pass: 0, warn: 0, info: 0 };
  for (const check of checks) summary[check.status]++;
  return { version: '0.1.0', platform: process.platform, checks, summary };
}

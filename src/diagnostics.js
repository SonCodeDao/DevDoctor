import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawnSync } from 'node:child_process';
import { checkMavenProject } from './maven-project.js';

export const version = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const result = (id, status, detail, hint = '') => ({ id, status, detail, hint });
const definitions = [
  ['java', ['-version'], 'Install the JDK required by your project and verify PATH.'],
  ['javac', ['-version'], 'Install a full JDK and verify that its bin directory is on PATH.'],
  ['mvn', ['-version'], 'Install Maven or use the project Maven wrapper if available.'],
  ['node', ['--version'], 'Install a supported Node.js LTS release.'],
  ['npm', ['--version'], 'Install npm with Node.js and verify PATH.'],
  ['git', ['--version'], 'Install Git and reopen your terminal.'],
];
export const profiles = ['all', 'auto', 'java', 'node'];
const javaTools = ['java', 'javac', 'mvn'];
const nodeTools = ['node', 'npm'];
export function runVersion(name, args) {
  // Names and arguments are fixed by definitions; never interpolate user input into a shell.
  const batch = process.platform === 'win32' && ['npm', 'mvn'].includes(name);
  return batch
    ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', name, ...args], { encoding: 'utf8', timeout: 4000, windowsHide: true })
    : spawnSync(name, args, { encoding: 'utf8', timeout: 4000, windowsHide: true });
}
export function checkTool(name, args, hint, run = runVersion) {
  return describeTool(name, hint, run(name, args));
}

function commandOutput(r) {
  return `${r.stdout || ''}\n${r.stderr || ''}`.replace(/\x1b\[[0-9;]*m/g, '').trim();
}

function describeTool(name, hint, r) {
  if (r.error?.code === 'ENOENT') return result(name, 'warn', 'Not found on PATH', hint);
  if (r.error?.code === 'ETIMEDOUT') return result(name, 'warn', 'Version check timed out', hint);
  if (r.error?.code === 'EACCES') return result(name, 'warn', 'Permission denied when executing command', hint);
  if (r.error) return result(name, 'warn', 'Could not execute version command', hint);
  if (r.signal) return result(name, 'warn', `Version command terminated by ${r.signal}`, hint);
  if (r.status !== 0) return result(name, 'warn', `Version command exited with code ${r.status}`, hint);
  const lines = commandOutput(r).split(/\r?\n/);
  const output = name === 'java' || name === 'javac'
    ? lines.find(line => javaVersionPatterns[name].test(line)) || lines[0]
    : lines[0];
  return result(name, 'pass', output.slice(0, 180) || 'Command available');
}

const javaVersionPatterns = {
  java: /^\s*(?:java|openjdk)\s+(?:version\s+)?"?(\d+(?:\.\d+)*)(?=["\s_+\-]|$)/mi,
  javac: /^\s*javac\s+(\d+(?:\.\d+)*)(?=["\s_+\-]|$)/mi,
  mvn: /^\s*Java version:\s*"?(\d+(?:\.\d+)*)(?=[",\s_+\-]|$)/mi,
};

function javaMajor(name, response) {
  if (response.error || response.signal || response.status !== 0) return undefined;
  const match = javaVersionPatterns[name].exec(commandOutput(response));
  if (!match) return undefined;
  const [first, second] = match[1].split('.').map(Number);
  const major = first === 1 ? second : first;
  return Number.isSafeInteger(major) && major > 0 ? major : undefined;
}

function compareJavaVersions(id, java, other, label, hint) {
  if (java === undefined || other === undefined) {
    return result(id, 'info', `Could not determine both java and ${label} major versions.`, hint);
  }
  const detail = `java ${java}; ${label} ${other}`;
  return java === other
    ? result(id, 'pass', `${detail} (matching major versions)`)
    : result(id, 'warn', `${detail} (different major versions)`, hint);
}
function isFile(filename) {
  try { return fs.statSync(filename).isFile(); }
  catch { return false; }
}

function isDirectory(directory) {
  try { return fs.statSync(directory).isDirectory(); }
  catch { return false; }
}

export function checkPath(env, platform = process.platform, directoryExists = isDirectory) {
  const key = platform === 'win32' ? Object.keys(env).find(name => name.toUpperCase() === 'PATH') : 'PATH';
  const value = env[key];
  if (!value) return result('PATH', 'warn', 'PATH is unset or empty', 'Configure PATH and reopen your terminal.');

  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  const entries = value.split(pathApi.delimiter);
  let relative = 0;
  let unavailable = 0;
  for (const entry of entries) {
    const directory = platform === 'win32' ? entry.replace(/^"(.*)"$/, '$1') : entry;
    if (!directory || !pathApi.isAbsolute(directory)) relative++;
    else if (!directoryExists(directory)) unavailable++;
  }
  if (relative || unavailable) {
    return result('PATH', 'warn', `${entries.length} entries; ${relative} empty or relative; ${unavailable} unavailable`,
      'Review PATH for empty, relative, missing or inaccessible directories.');
  }
  return result('PATH', 'pass', `${entries.length} entries; all are accessible directories`);
}

export function checkHome(id, value, candidates, exists = isFile) {
  if (!value) return result(id, 'info', 'Not set', `Set ${id} if your project requires it.`);
  const found = candidates.some(candidate => exists(path.join(value, candidate)));
  return found ? result(id, 'pass', 'Configured; expected file exists') : result(id, 'warn', 'Configured, but expected executable was not found', `Check ${id} points to the installation root.`);
}

export function checkJavaHome(value, platform = process.platform, exists = isFile) {
  const suffix = platform === 'win32' ? '.exe' : '';
  const runtime = checkHome('JAVA_HOME', value, [`bin/java${suffix}`], exists);
  if (runtime.status !== 'pass') return runtime;
  if (!exists(path.join(value, `bin/javac${suffix}`))) {
    return result('JAVA_HOME', 'warn', 'Java runtime found, but JDK compiler was not found',
      'Set JAVA_HOME to the root of a full JDK required by your project.');
  }
  return result('JAVA_HOME', 'pass', 'Configured; Java runtime and JDK compiler files exist');
}

export function checkMavenWrapper(dir, platform = process.platform, exists = isFile) {
  const id = 'maven-wrapper';
  const script = platform === 'win32' ? 'mvnw.cmd' : 'mvnw';
  const hasScript = exists(path.join(dir, script));
  const hasOtherScript = exists(path.join(dir, platform === 'win32' ? 'mvnw' : 'mvnw.cmd'));
  const hasConfig = exists(path.join(dir, '.mvn', 'wrapper', 'maven-wrapper.properties'));
  if (!hasScript && !hasOtherScript && !hasConfig) {
    return result(id, 'info', 'No Maven wrapper files detected', 'Use system Maven or add the Maven wrapper if the project requires it.');
  }
  if (!hasScript || !hasConfig) {
    const missing = [!hasScript && script, !hasConfig && '.mvn/wrapper/maven-wrapper.properties'].filter(Boolean);
    return result(id, 'warn', `Missing ${missing.join(' and ')}`, 'Restore the missing wrapper files from the trusted project repository.');
  }
  return result(id, 'pass', 'Platform wrapper script and configuration file exist');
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
export async function scan({
  dir = process.cwd(), port = 8080, profile = 'all', env = process.env, run = runVersion, exists = fs.existsSync,
  homeExists = exists === fs.existsSync ? isFile : exists,
  projectFileExists = exists === fs.existsSync ? isFile : exists,
  directoryExists = isDirectory, probe = probePort, readPom,
} = {}) {
  if (!profiles.includes(profile)) throw new Error('Profile must be all, auto, java, or node.');
  let gradleWithoutMaven = false;
  if (profile === 'auto') {
    const mavenProject = ['pom.xml', 'mvnw', 'mvnw.cmd']
      .some(marker => projectFileExists(path.join(dir, marker)));
    const gradleProject = ['build.gradle', 'build.gradle.kts']
      .some(marker => projectFileExists(path.join(dir, marker)));
    const javaProject = mavenProject || gradleProject;
    gradleWithoutMaven = gradleProject && !mavenProject;
    const nodeProject = projectFileExists(path.join(dir, 'package.json'));
    profile = javaProject === nodeProject ? 'all' : javaProject ? 'java' : 'node';
  }
  const includesJava = profile !== 'node';
  const includesNode = profile !== 'java';
  const includesMaven = includesJava && !gradleWithoutMaven;
  const javaVersions = {};
  const wrapper = includesMaven ? checkMavenWrapper(dir, process.platform, projectFileExists) : undefined;
  const selected = definitions.filter(([name]) => name === 'git' ||
    (includesJava && javaTools.includes(name) && (name !== 'mvn' || includesMaven)) || (includesNode && nodeTools.includes(name)));
  const checks = selected.map(([name, args, hint]) => {
    const response = run(name, args);
    if (Object.hasOwn(javaVersionPatterns, name)) javaVersions[name] = javaMajor(name, response);
    const recommendation = name === 'mvn' && wrapper.status === 'pass'
      ? 'Use the project Maven wrapper in the trusted project directory, or verify the system Maven installation.'
      : hint;
    return describeTool(name, recommendation, response);
  });
  checks.push(checkPath(env, process.platform, directoryExists));
  if (includesJava) {
    checks.push(checkJavaHome(env.JAVA_HOME, process.platform, homeExists));
    checks.push(compareJavaVersions('java-toolchain', javaVersions.java, javaVersions.javac, 'javac',
      'Ensure java and javac use the intended JDK through PATH and JAVA_HOME.'));
  }
  if (includesMaven) {
    checks.push(checkHome('MAVEN_HOME', env.MAVEN_HOME, [process.platform === 'win32' ? 'bin/mvn.cmd' : 'bin/mvn'], homeExists));
    checks.push(compareJavaVersions('maven-java', javaVersions.java, javaVersions.mvn, 'Maven Java',
      'Check JAVA_HOME and Maven runtime selection; different JDKs may be intentional.'));
    checks.push(wrapper, checkMavenProject(dir, javaVersions.mvn, javaVersions.javac, readPom));
  }
  if (includesJava) {
    checks.push(checkHome('CATALINA_HOME', env.CATALINA_HOME, ['bin/startup.sh', 'bin/startup.bat'], homeExists));
  }
  checks.push(inspectProject(dir, exists), await checkPort(port, probe));
  const summary = { pass: 0, warn: 0, info: 0 };
  for (const check of checks) summary[check.status]++;
  return { version, platform: process.platform, checks, summary };
}

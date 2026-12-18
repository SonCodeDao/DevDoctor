import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawnSync } from 'node:child_process';
import { checkMavenProject } from './maven-project.js';
import { scanNodeProject } from './node-project.js';
import { scanPythonProject } from './python-project.js';
import { dockerMarkers, scanDockerProject } from './docker-project.js';
import { commandOutput, finding as result } from './check-utils.js';
import { databasePorts, checkDatabase, scanDotnet, scanGradle } from './additional-specialties.js';

export const version = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const definitions = [
  ['java', ['-version'], 'Install the JDK required by your project and verify PATH.'],
  ['javac', ['-version'], 'Install a full JDK and verify that its bin directory is on PATH.'],
  ['mvn', ['-version'], 'Install Maven or use the project Maven wrapper if available.'],
  ['git', ['--version'], 'Install Git and reopen your terminal.'],
];
const specialties = ['java', 'node', 'python', 'docker', 'dotnet', 'gradle', 'database'];
export const profiles = ['auto', 'general', 'all', ...specialties];
const projectMarkers = {
  maven: ['pom.xml', 'mvnw', 'mvnw.cmd'],
  gradle: ['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts', 'gradlew', 'gradlew.bat'],
  node: ['package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb', '.nvmrc', '.node-version'],
  python: ['pyproject.toml', 'requirements.txt', 'setup.py', 'setup.cfg', 'Pipfile', 'Pipfile.lock', 'poetry.lock', 'uv.lock', '.python-version', '.venv/pyvenv.cfg'],
  docker: dockerMarkers,
  dotnet: ['global.json', 'Directory.Build.props', 'Directory.Packages.props'],
  database: [],
};
const dependencyManagers = ['npm', 'pnpm', 'yarn', 'bun', 'uv', 'poetry', 'pipenv'];
export function runVersion(name, args, { cwd, timeout = 4000, env } = {}) {
  // Only fixed version commands are sent through the Windows command interpreter.
  const batch = process.platform === 'win32' && (name === 'mvn' || dependencyManagers.includes(name));
  if (batch && (args.length !== 1 || args[0] !== (name === 'mvn' ? '-version' : '--version'))) {
    return { error: { code: 'EINVAL' } };
  }
  const options = { encoding: 'utf8', timeout, windowsHide: true, cwd, env };
  if (name === 'dotnet') options.env = { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', DOTNET_SKIP_FIRST_TIME_EXPERIENCE: '1', DOTNET_GENERATE_ASPNET_CERTIFICATE: 'false', DOTNET_ADD_GLOBAL_TOOLS_TO_PATH: 'false', DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE: 'true' };
  if (dependencyManagers.includes(name)) {
    options.cwd = path.dirname(process.execPath);
    options.env = { ...(env || process.env), COREPACK_ENABLE_NETWORK: '0', COREPACK_ENABLE_PROJECT_SPEC: '0',
      COREPACK_ENABLE_DOWNLOAD_PROMPT: '0', YARN_ENABLE_NETWORK: '0', YARN_IGNORE_PATH: '1',
      npm_config_offline: 'true', npm_config_manage_package_manager_versions: 'false', npm_config_update_notifier: 'false',
      UV_OFFLINE: 'true', PIP_DISABLE_PIP_VERSION_CHECK: '1' };
  }
  return batch
    ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', name, ...args], options)
    : spawnSync(name, args, options);
}
export function checkTool(name, args, hint, run = runVersion) {
  return describeTool(name, hint, run(name, args));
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
  const relative = [];
  const unavailable = [];
  for (const [index, entry] of entries.entries()) {
    const directory = platform === 'win32' ? entry.replace(/^"(.*)"$/, '$1') : entry;
    if (!directory || !pathApi.isAbsolute(directory) || (platform === 'win32' && pathApi.parse(directory).root.length === 1)) relative.push(index + 1);
    else if (!directoryExists(directory)) unavailable.push(index + 1);
  }
  if (relative.length || unavailable.length) {
    const positions = values => values.slice(0, 8).join(', ') + (values.length > 8 ? ', …' : '');
    const locations = [relative.length && `empty/relative entries ${positions(relative)}`, unavailable.length && `unavailable entries ${positions(unavailable)}`].filter(Boolean).join('; ');
    return result('PATH', 'warn', `${entries.length} entries; ${relative.length} empty or relative; ${unavailable.length} unavailable`,
      `Review PATH positions (1-based): ${locations}.`);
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
  const markers = [...new Set([...Object.values(projectMarkers).flat(), '.git'])];
  const found = markers.filter(name => exists(path.join(dir, name)));
  return result('project', 'info', found.length ? found.join(', ') : 'No supported project markers found', 'Markers indicate project type, not compatibility.');
}

export function checkGitIdentity(dir, run, exists = fs.existsSync) {
  const id = 'git-identity';
  if (!exists(path.join(dir, '.git'))) return result(id, 'info', 'No Git repository marker in the selected directory');
  const keys = ['user.name', 'user.email'];
  const values = keys.map(key => run('git', ['-C', dir, 'config', '--get', key]));
  if (values.some(value => value.error || value.signal || ![0, 1].includes(value.status))) {
    return result(id, 'info', 'Could not read the effective Git commit identity', 'Check repository access and Git configuration.');
  }
  const missing = keys.filter((_, index) => values[index].status !== 0 || !values[index].stdout?.trim());
  if (missing.length) return result(id, 'warn', `Git commit identity is missing ${missing.join(' and ')}`, 'Configure the intended Git commit name and email for this repository.');
  if (!/^[^\s@<>]+@[^\s@<>]+$/.test(values[1].stdout.trim())) {
    return result(id, 'warn', 'Git user.email is configured but does not resemble an email address', 'Review the intended Git commit email for this repository.');
  }
  return result(id, 'pass', 'Git commit name and email are configured');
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
  dir = process.cwd(), port = 8080, ports = [port], profile = 'auto', env = process.env, run = runVersion, exists = fs.existsSync,
  homeExists = exists === fs.existsSync ? isFile : exists,
  projectFileExists = exists === fs.existsSync ? isFile : exists,
  directoryExists = isDirectory, probe = probePort, readPom, readProjectFile, dockerProbe, database,
} = {}) {
  if (!profiles.includes(profile)) throw new Error(`Profile must be one of: ${profiles.join(', ')}.`);
  if (database !== undefined && !Object.hasOwn(databasePorts, database)) throw new Error('Unknown database service.');
  if (!Array.isArray(ports) || !ports.length || ports.some(value => !Number.isInteger(value) || value < 1 || value > 65535)) {
    throw new Error('Ports must be integers between 1 and 65535.');
  }
  const hasMarker = key => projectMarkers[key].some(marker => projectFileExists(path.join(dir, marker)));
  const mavenProject = profile === 'auto' && hasMarker('maven');
  const gradleProject = profile === 'auto' && hasMarker('gradle');
  let dotnetProject = false;
  if (profile === 'auto') {
    try { dotnetProject = fs.readdirSync(dir, { withFileTypes: true }).some(entry => entry.isFile() && /\.(?:csproj|fsproj|vbproj|sln|slnx)$/i.test(entry.name)); } catch { /* Other markers still apply. */ }
  }
  const detected = profile === 'auto' ? specialties.filter(name => name === 'java' ? mavenProject || gradleProject : name === 'dotnet' ? dotnetProject || hasMarker(name) : name === 'database' ? Boolean(database) : hasMarker(name)) : [];
  const selectedProfiles = profile === 'all' ? [...specialties] : profile === 'auto' ? (detected.length ? detected : ['general']) : [profile];
  if (database && !selectedProfiles.includes('database')) selectedProfiles.push('database');
  const includesJava = selectedProfiles.includes('java') || selectedProfiles.includes('gradle');
  const includesMaven = selectedProfiles.includes('java') && !(profile === 'auto' && gradleProject && !mavenProject);
  const javaVersions = {};
  const wrapper = includesMaven ? checkMavenWrapper(dir, process.platform, projectFileExists) : undefined;
  const selected = definitions.filter(([name]) => name === 'git' || (includesJava && (name !== 'mvn' || includesMaven)));
  const checks = selected.map(([name, args, hint]) => {
    const response = run(name, args);
    if (Object.hasOwn(javaVersionPatterns, name)) javaVersions[name] = javaMajor(name, response);
    const recommendation = name === 'mvn' && wrapper.status === 'pass'
      ? 'Use the project Maven wrapper in the trusted project directory, or verify the system Maven installation.'
      : hint;
    return describeTool(name, recommendation, response);
  });
  if (checks.find(check => check.id === 'git')?.status === 'pass') checks.push(checkGitIdentity(dir, run, exists));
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
  if (selectedProfiles.includes('node')) checks.push(...scanNodeProject({ dir, run, exists: projectFileExists, read: readProjectFile }));
  if (selectedProfiles.includes('python')) checks.push(...scanPythonProject({ dir, env, run, exists: projectFileExists, read: readProjectFile }));
  if (selectedProfiles.includes('docker')) checks.push(...await scanDockerProject({ dir, env, run, exists: projectFileExists, probe: dockerProbe }));
  if (selectedProfiles.includes('dotnet')) checks.push(...scanDotnet(dir, run));
  if (selectedProfiles.includes('gradle')) checks.push(...scanGradle(dir, process.platform, projectFileExists, readProjectFile));
  if (selectedProfiles.includes('database') || database) {
    for (const service of database ? [database] : Object.keys(databasePorts)) checks.push(await checkDatabase(service, probe, Boolean(database)));
  }
  checks.push(inspectProject(dir, exists));
  for (const selectedPort of new Set(ports)) checks.push(await checkPort(selectedPort, probe));
  const summary = { pass: 0, warn: 0, info: 0 };
  for (const check of checks) summary[check.status]++;
  return { version, platform: process.platform, profiles: [...selectedProfiles], checks, summary };
}

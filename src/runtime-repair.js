import fs from 'node:fs';
import path from 'node:path';
import semver from 'semver';
import { commandFailure, commandOutput, readTextFile } from './check-utils.js';
import { checkMavenProject } from './maven-project.js';
import { scanNodeProject } from './node-project.js';

const kinds = { JAVA_HOME: 'java', 'java-toolchain': 'java', 'maven-project-java': 'java', PATH: 'path', 'node-engine': 'node', 'node-version-file': 'node' };
const configName = kind => `.devdoctor-${kind}.json`;
const file = name => fs.statSync(name, { throwIfNoEntry: false })?.isFile();
const absolute = value => typeof value === 'string' && path.isAbsolute(value) && !/[\r\n\0]/.test(value);

export function cleanPath(value, platform = process.platform, preferred = []) {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const seen = new Set();
  return [...preferred, ...(value || '').split(paths.delimiter)].filter(entry => {
    if (!entry) return false;
    // Preserve relative and unavailable entries; their intent cannot be inferred safely.
    const key = platform === 'win32' ? entry.toLowerCase() : entry;
    if (seen.has(key)) return false;
    seen.add(key); return true;
  }).join(paths.delimiter);
}

function major(output, name) {
  const match = new RegExp(`^(?:${name === 'java' ? 'java|openjdk' : 'javac'})\\s+(?:version\\s+)?"?(\\d+)(?:\\.(\\d+))?`, 'mi').exec(output);
  return match ? Number(match[1] === '1' ? match[2] : match[1]) : undefined;
}

function validateJava(home, dir, run) {
  if (!absolute(home)) return 'Supply an absolute JDK installation directory with --jdk.';
  const suffix = process.platform === 'win32' ? '.exe' : '';
  const java = path.join(home, 'bin', `java${suffix}`), javac = path.join(home, 'bin', `javac${suffix}`);
  if (!file(java) || !file(javac)) return 'The selected directory does not contain java and javac.';
  const runtime = run(java, ['-version']), compiler = run(javac, ['-version']);
  const a = major(commandOutput(runtime), 'java'), b = major(commandOutput(compiler), 'javac');
  if (commandFailure(runtime) || commandFailure(compiler) || !a || a !== b) return 'The selected Java and javac versions could not be verified as matching.';
  const requirement = checkMavenProject(dir, a, b);
  if (requirement.status === 'warn') return requirement.detail;
}

function validateNode(home, dir, run) {
  if (!absolute(home)) return 'Supply the absolute directory containing Node.js with --node-home.';
  const node = path.join(home, process.platform === 'win32' ? 'node.exe' : 'node');
  if (!file(node)) return 'The selected directory does not contain a Node.js executable.';
  const r = run(node, ['--version']);
  if (commandFailure(r) || !semver.valid(commandOutput(r).trim())) return 'The selected Node.js version could not be verified.';
  const checks = scanNodeProject({ dir, run: name => name === 'node' ? r : { error: { code: 'ENOENT' } }, exists: () => false });
  const mismatch = checks.find(check => ['node-engine', 'node-version-file', 'node-project'].includes(check.id) && check.status === 'warn');
  return mismatch?.detail;
}

export function planRuntimeRepair(id, { dir, run, jdk, nodeHome, env = process.env }) {
  const kind = Object.hasOwn(kinds, id) ? kinds[id] : undefined;
  if (!kind) return undefined;
  const target = path.join(fs.realpathSync(dir), configName(kind));
  const unavailable = reason => ({ id, status: 'unavailable', reason });
  try { fs.lstatSync(target); return unavailable('Repair file already exists; review or remove it before replacing it.'); } catch (error) { if (error.code !== 'ENOENT') return unavailable('Cannot inspect the repair file.'); }
  let home;
  if (kind === 'java') {
    home = jdk;
    if (!home) {
      const r = run('java', ['-XshowSettings:properties', '-version']);
      if (!commandFailure(r)) home = /^\s*java\.home\s*=\s*(.+)$/m.exec(commandOutput(r))?.[1].trim();
    }
    const problem = validateJava(home, dir, run); if (problem) return unavailable(problem);
  } else if (kind === 'node') {
    home = nodeHome;
    const problem = validateNode(home, dir, run); if (problem) return unavailable(problem);
  } else {
    const key = Object.keys(env).find(name => name.toUpperCase() === 'PATH') || 'PATH';
    if (cleanPath(env[key]) === (env[key] || '')) return unavailable('No empty or duplicate PATH entries detected; unavailable and relative entries need manual review.');
  }
  return { id, kind, status: 'ready', target, configuration: { kind, ...(home ? { home } : {}) }, sideEffects: 'Writes a new project-local repair file. Applies only when using devdoctor verify --repaired or devdoctor run; no persistent system environment changes.', recovery: `Remove ${configName(kind)} to undo the repair.` };
}

export async function executeRuntimeRepair(plan, { confirm, run }) {
  if (!Object.hasOwn(kinds, plan.id) || kinds[plan.id] !== plan.kind || !absolute(plan.target) || path.basename(plan.target) !== configName(plan.kind) || plan.configuration?.kind !== plan.kind || plan.status !== 'ready') return { status: 'unavailable', detail: 'Invalid repair plan.' };
  if (!await confirm(plan)) return { status: 'cancelled', detail: 'No changes made.' };
  const dir = path.dirname(plan.target);
  const problem = plan.kind === 'java' ? validateJava(plan.configuration.home, dir, run) : plan.kind === 'node' ? validateNode(plan.configuration.home, dir, run) : undefined;
  if (problem) return { status: 'failed', detail: problem };
  try {
    const content = JSON.stringify(plan.configuration, null, 2) + '\n';
    fs.writeFileSync(plan.target, content, { flag: 'wx', mode: 0o600 });
    if (fs.readFileSync(plan.target, 'utf8') !== content) throw new Error('Verification failed');
    return { status: 'resolved', detail: 'Project-local repair file created and verified. Use devdoctor verify --repaired or devdoctor run to apply it to a child process.', recovery: plan.recovery };
  } catch { return { status: 'failed', detail: 'Could not safely create or verify the new repair file.', recovery: plan.recovery }; }
}

export function repairedEnvironment(dir, env = process.env) {
  const result = { ...env }, preferred = [];
  const key = Object.keys(result).find(name => process.platform === 'win32' ? name.toUpperCase() === 'PATH' : name === 'PATH') || 'PATH';
  let applied = false;
  for (const kind of ['java', 'node', 'path']) {
    const text = readTextFile(path.join(dir, configName(kind))); if (text === undefined) continue;
    const data = JSON.parse(text);
    if (data?.kind !== kind || (kind !== 'path' && (!absolute(data.home) || !fs.statSync(data.home, { throwIfNoEntry: false })?.isDirectory()))) throw new Error(`Invalid ${configName(kind)}`);
    if (kind === 'java') {
      if (process.platform === 'win32') for (const name of Object.keys(result)) if (name.toUpperCase() === 'JAVA_HOME') delete result[name];
      result.JAVA_HOME = data.home; preferred.push(path.join(data.home, 'bin'));
    }
    if (kind === 'node') preferred.push(data.home);
    applied = true;
  }
  if (!applied) throw new Error('No project-local repair files found.');
  result[key] = cleanPath(result[key], process.platform, preferred);
  return result;
}

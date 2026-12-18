import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'smol-toml';
import { satisfies, valid, validRange } from '@renovatebot/pep440';
import { commandFailure, commandOutput, finding, readTextFile } from './check-utils.js';

export const metadataScript = [
  'import json, os, sys',
  'v = sys.version_info',
  'suffix = {"alpha":"a", "beta":"b", "candidate":"rc", "final":""}[v.releaselevel]',
  'version = "%d.%d.%d" % v[:3] + (suffix + str(v.serial) if suffix else "")',
  'print(json.dumps({"version":version,"prefix":os.path.realpath(sys.prefix),"basePrefix":os.path.realpath(getattr(sys,"base_prefix",sys.prefix)),"executable":sys.executable}))',
].join('\n');

export function findPython(run, platform, env) {
  const candidates = platform === 'win32' ? [['python', []], ['py', ['-3']], ['python3', []]]
    : env.VIRTUAL_ENV || env.CONDA_PREFIX ? [['python', []], ['python3', []]] : [['python3', []], ['python', []]];
  let allMissing = true;
  for (const [name, prefix] of candidates) {
    const response = run(name, [...prefix, '-I', '-c', metadataScript]);
    if (response.error?.code !== 'ENOENT') allMissing = false;
    if (commandFailure(response)) continue;
    try {
      const metadata = JSON.parse(response.stdout.trim());
      if (typeof metadata?.version !== 'string' || !metadata.version.startsWith('3.') || !valid(metadata.version) ||
          typeof metadata.prefix !== 'string' || typeof metadata.basePrefix !== 'string') continue;
      return { name, prefix, metadata, check: finding('python', 'pass', `Python ${metadata.version} (${[name, ...prefix].join(' ')})`) };
    } catch { /* Try the next fixed interpreter command. */ }
  }
  return { check: finding('python', 'warn', allMissing ? 'Python 3 not found on PATH' : 'No usable Python 3 interpreter returned version metadata',
    'Install Python 3 or activate the project virtual environment and reopen your terminal.') };
}

function normalizePath(value, platform) {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  let normalized = value;
  if (platform === process.platform) {
    try { normalized = fs.realpathSync.native(value); } catch { /* A stale environment path remains comparable. */ }
  }
  normalized = paths.normalize(normalized).replace(/[\\/]$/, '');
  return platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function virtualEnvironment(interpreter, env, dir, exists, platform) {
  const id = 'python-venv';
  const metadata = interpreter.metadata;
  if (!metadata) return finding(id, 'info', 'Python environment could not be determined');
  const prefix = normalizePath(metadata.prefix, platform);
  const basePrefix = normalizePath(metadata.basePrefix, platform);
  const active = env.VIRTUAL_ENV || env.CONDA_PREFIX;
  if (active) {
    if (prefix !== normalizePath(active, platform)) {
      return finding(id, 'warn', 'Selected Python interpreter does not match the configured environment', 'Reactivate the intended virtual environment and verify PATH.');
    }
    return finding(id, 'pass', 'Selected Python matches the configured virtual or Conda environment');
  }
  if (prefix !== basePrefix) return finding(id, 'pass', 'Selected interpreter is running in a virtual environment');
  if (exists(path.join(dir, '.venv', 'pyvenv.cfg'))) {
    return finding(id, 'warn', 'Project .venv exists but the selected Python uses its base environment', 'Activate the project .venv or select the intended interpreter.');
  }
  return finding(id, 'info', 'Selected Python uses its base environment', 'Use a virtual environment when installing project dependencies.');
}

export function projectRequirement(dir, version, read = readTextFile) {
  const id = 'python-requires';
  try {
    const text = read(path.join(dir, 'pyproject.toml'));
    if (text === undefined) return finding(id, 'info', 'No pyproject.toml found');
    const project = parse(text).project;
    const range = project?.['requires-python'];
    if (range === undefined) return finding(id, 'info', 'No project.requires-python declaration found');
    if (typeof range !== 'string' || !range.trim() || range.length > 256 || range.includes('===') || !validRange(range)) {
      return finding(id, 'warn', 'project.requires-python is not a supported PEP 440 specifier', 'Check the Python version requirement in pyproject.toml.');
    }
    const required = range.trim().replace(/\s+/g, ' ');
    if (!version) return finding(id, 'info', `project.requires-python requires ${required}; interpreter version could not be determined`);
    return satisfies(version, range) ? finding(id, 'pass', `Python ${version} satisfies project.requires-python (${required})`)
      : finding(id, 'warn', `Python ${version} does not satisfy project.requires-python (${required})`, 'Select a compatible Python interpreter and recreate or activate the project environment if needed.');
  } catch {
    return finding(id, 'warn', 'Could not read or parse pyproject.toml', 'Check that pyproject.toml is valid UTF-8 TOML and at most 256 KiB.');
  }
}

export function versionPin(dir, version, read = readTextFile) {
  const id = 'python-version-file';
  try {
    const text = read(path.join(dir, '.python-version'));
    if (text === undefined) return finding(id, 'info', 'No .python-version file found');
    const pin = text.trim();
    if (pin.length > 32 || !/^3(?:\.\d+){1,2}$/.test(pin)) return finding(id, 'info', '.python-version has a nonnumeric or multi-version value', 'Resolve the version using the project version manager.');
    if (!version) return finding(id, 'info', '.python-version is present; interpreter version is unknown');
    const range = pin.split('.').length === 2 ? `==${pin}.*` : `==${pin}`;
    return satisfies(version, range) ? finding(id, 'pass', `Python ${version} matches .python-version`)
      : finding(id, 'warn', `Python ${version} does not match .python-version (${pin})`, 'Select the declared Python version.');
  } catch {
    return finding(id, 'warn', 'Could not read .python-version', 'Check that .python-version is a valid local UTF-8 file.');
  }
}

export function scanPythonProject({ dir, env, run, exists, platform = process.platform, read = readTextFile }) {
  const interpreter = findPython(run, platform, env);
  const checks = [interpreter.check];
  const managerMarkers = { 'uv.lock': 'uv', 'poetry.lock': 'poetry', Pipfile: 'pipenv', 'Pipfile.lock': 'pipenv' };
  const managers = [...new Set(Object.entries(managerMarkers).filter(([file]) => exists(path.join(dir, file))).map(([, name]) => name))];

  if (!interpreter.metadata) checks.push(finding('pip', 'info', 'Could not check pip without a usable Python interpreter'));
  else {
    const response = run(interpreter.name, [...interpreter.prefix, '-I', '-m', 'pip', '--version']);
    const failure = commandFailure(response);
    const match = /^pip\s+([\w.+-]+)/m.exec(commandOutput(response));
    checks.push(failure || !match
      ? finding('pip', managers.length ? 'info' : 'warn', 'pip could not be verified for the selected interpreter', 'Verify pip for that interpreter or use the project package manager.')
      : finding('pip', 'pass', `pip ${match[1]} is available for the selected Python`));
  }

  for (const manager of managers) {
    const response = run(manager, ['--version']);
    const failure = commandFailure(response);
    checks.push(failure ? finding(manager, 'warn', failure, `Install ${manager} using the project's trusted installation instructions.`)
      : finding(manager, 'pass', `${manager} version command succeeded`));
  }
  if (managers.length > 1) checks.push(finding('python-package-manager', 'warn', `Multiple Python package manager markers: ${managers.join(', ')}`, 'Confirm the intended package manager and lockfile.'));
  else checks.push(finding('python-package-manager', 'info', managers.length ? `Detected ${managers[0]} project markers` : 'Using interpreter-bound pip checks'));
  checks.push(virtualEnvironment(interpreter, env, dir, exists, platform), projectRequirement(dir, interpreter.metadata?.version, read), versionPin(dir, interpreter.metadata?.version, read));
  return checks;
}

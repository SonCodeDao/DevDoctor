import path from 'node:path';
import semver from 'semver';
import { commandFailure, commandOutput, finding, readTextFile } from './check-utils.js';

const lockfiles = {
  'package-lock.json': 'npm',
  'npm-shrinkwrap.json': 'npm',
  'pnpm-lock.yaml': 'pnpm',
  'yarn.lock': 'yarn',
  'bun.lock': 'bun',
  'bun.lockb': 'bun',
};
const supportedManagers = ['npm', 'pnpm', 'yarn', 'bun'];

function readManifest(dir, read) {
  try {
    const text = read(path.join(dir, 'package.json'));
    if (text === undefined) return { check: finding('node-project', 'info', 'No package.json found') };
    const manifest = JSON.parse(text);
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw new Error('Invalid manifest');
    return { manifest, check: finding('node-project', 'pass', 'package.json parsed successfully') };
  } catch {
    return { check: finding('node-project', 'warn', 'Could not read or parse package.json', 'Check that package.json is valid UTF-8 JSON and at most 256 KiB.') };
  }
}

function runtime(name, run) {
  const response = run(name, ['--version']);
  const failure = commandFailure(response);
  const hint = name === 'node' ? 'Install or select the Node.js version required by your project.'
    : `Install or enable ${name} using the project's trusted installation instructions.`;
  if (failure) return { check: finding(name, 'warn', failure, hint) };
  const lines = commandOutput(response).split(/\r?\n/);
  const rawVersion = lines.find(line => semver.valid(line.trim()));
  const version = rawVersion && semver.valid(rawVersion.trim());
  return { version, check: finding(name, 'pass', (rawVersion || lines[0] || 'Command available').slice(0, 180)) };
}

function engineCheck(name, range, installed) {
  const id = `${name}-engine`;
  if (range === undefined) return finding(id, 'info', `No engines.${name} requirement declared`);
  if (typeof range !== 'string' || range.length > 256 || !semver.validRange(range)) {
    return finding(id, 'warn', `engines.${name} is not a supported SemVer range`, 'Review the engines field in package.json.');
  }
  const required = range.trim().replace(/\s+/g, ' ') || '*';
  if (!installed) return finding(id, 'info', `engines.${name} requires ${required}; installed version could not be determined`);
  return semver.satisfies(installed, range)
    ? finding(id, 'pass', `${name} ${installed} satisfies engines.${name} (${required})`)
    : finding(id, 'warn', `${name} ${installed} does not satisfy engines.${name} (${required})`, 'Select a compatible version using your preferred version manager and reopen the terminal.');
}

function checkVersionPin(dir, node, read) {
  const id = 'node-version-file';
  try {
    const pins = ['.nvmrc', '.node-version'].map(file => ({ file, value: read(path.join(dir, file)) }))
      .filter(pin => pin.value !== undefined);
    if (!pins.length) return finding(id, 'info', 'No Node.js version file found');
    const numericPins = pins.map(({ file, value }) => ({ file, range: value.trim().replace(/^v/, '') }));
    if (numericPins.some(pin => !/^\d+(?:\.\d+){0,2}$/.test(pin.range) || !semver.validRange(pin.range))) {
      return finding(id, 'info', 'A Node.js version file uses an alias or unsupported value', 'Resolve the version with your version manager.');
    }
    if (!node) return finding(id, 'info', 'Node.js version file is present; installed version is unknown');
    const mismatched = numericPins.filter(pin => !semver.satisfies(node, pin.range));
    return mismatched.length
      ? finding(id, 'warn', `Node.js ${node} does not match ${mismatched.map(pin => `${pin.file} (${pin.range})`).join(' and ')}`, 'Select the declared version using your version manager.')
      : finding(id, 'pass', `Node.js ${node} matches the numeric version file(s)`);
  } catch {
    return finding(id, 'warn', 'Could not read a Node.js version file', 'Check that .nvmrc and .node-version are valid local UTF-8 files.');
  }
}

export function scanNodeProject({ dir, run, exists, read = readTextFile }) {
  const { manifest, check } = readManifest(dir, read);
  const checks = [check];
  const foundLocks = Object.keys(lockfiles).filter(file => exists(path.join(dir, file)));
  const lockManagers = [...new Set(foundLocks.map(file => lockfiles[file]))];
  const declared = manifest?.packageManager;
  const declaration = typeof declared === 'string' && declared.length <= 256
    ? /^([a-z]+)@(.+)$/.exec(declared) : null;
  const declaredManager = declaration && supportedManagers.includes(declaration[1]) ? declaration[1] : undefined;
  const manager = declaredManager ?? (declared === undefined && lockManagers.length === 1 ? lockManagers[0] : undefined);
  const selectedManager = manager ?? (declared === undefined && lockManagers.length <= 1 ? 'npm' : undefined);
  const node = runtime('node', run);
  checks.unshift(node.check);
  const installed = new Map();
  if (selectedManager) {
    const selected = runtime(selectedManager, run);
    installed.set(selectedManager, selected.version);
    checks.push(selected.check);
  }
  if (manifest?.engines?.npm !== undefined && selectedManager !== 'npm') {
    const npm = runtime('npm', run);
    installed.set('npm', npm.version);
    checks.push(npm.check);
  }
  checks.push(engineCheck('node', manifest?.engines?.node, node.version), checkVersionPin(dir, node.version, read));
  if (manifest?.engines?.npm !== undefined) checks.push(engineCheck('npm', manifest.engines.npm, installed.get('npm')));

  if (declared === undefined) {
    checks.push(finding('node-package-manager', 'info', selectedManager ? `Using ${selectedManager} inferred from project files or default` : 'Package manager is ambiguous'));
  } else if (!declaredManager || !semver.valid(declaration[2])) {
    checks.push(finding('node-package-manager', 'info', 'packageManager does not declare a supported exact version', 'Review the packageManager field; only exact npm, pnpm, Yarn and Bun versions are compared.'));
  } else {
    const present = installed.get(declaredManager);
    const expected = semver.valid(declaration[2]);
    checks.push(!present ? finding('node-package-manager', 'info', `Declared ${declaredManager} version could not be compared`)
      : semver.eq(present, expected) ? finding('node-package-manager', 'pass', `${declaredManager} ${present} matches packageManager`)
        : finding('node-package-manager', 'warn', `${declaredManager} ${present} differs from declared ${expected}`, 'Use the package manager and version selected by the project.'));
  }

  if (!foundLocks.length) checks.push(finding('node-lockfiles', 'info', 'No supported package manager lockfile found'));
  else if (lockManagers.length > 1 || (declaredManager && lockManagers.some(name => name !== declaredManager))) {
    checks.push(finding('node-lockfiles', 'warn', `Mixed or inconsistent lockfiles: ${foundLocks.join(', ')}`, 'Confirm the intended package manager and retain the authoritative lockfile in the project.'));
  } else checks.push(finding('node-lockfiles', 'pass', `Detected ${foundLocks.join(', ')}`));
  return checks;
}

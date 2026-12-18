import fs from 'node:fs';
import path from 'node:path';
import { findPython, metadataScript, projectRequirement, versionPin } from './python-project.js';
import { commandFailure } from './check-utils.js';

const issues = {
  PATH: ['PATH contains missing, empty or relative entries.', 'Review the reported entry positions and update user PATH using the operating system settings.', 'Run devdoctor verify --profile general.'],
  JAVA_HOME: ['The configured Java installation may be absent or incomplete.', 'Locate a full JDK and configure JAVA_HOME to its installation root; verify java and javac.', 'Run devdoctor verify --profile java.'],
  'java-toolchain': ['Java runtime and compiler may use different JDKs.', 'Select the intended JDK using PATH and JAVA_HOME.', 'Run devdoctor verify --profile java.'],
  'maven-project-java': ['Maven or PATH compiler may be older than the directly declared requirement.', 'Select an appropriate JDK; check Maven toolchains and effective POM.', 'Run devdoctor verify --profile java.'],
  'git-identity': ['Git commit name or email is missing or malformed.', 'Set the intended commit identity in the repository using git config --local user.name and git config --local user.email; use your own values.', 'Run devdoctor verify --profile general.'],
  'node-engine': ['Installed Node.js may not satisfy the project engine range.', 'Select a compatible version with your trusted version manager.', 'Run devdoctor verify --profile node.'],
  'python-requires': ['Selected Python may not satisfy project.requires-python.', 'Select a compatible interpreter before creating or activating an environment.', 'Run devdoctor verify --profile python.'],
  'python-venv': ['The project may need an isolated Python virtual environment.', 'Create a new project-local .venv only when none exists, then activate it. Existing environments require manual review.', 'Run devdoctor verify --profile python after activation.'],
  'docker-engine': ['Docker Engine may be unreachable or permissions may be insufficient.', 'Verify the selected context and start your intended local Docker Engine or Desktop.', 'Run devdoctor verify --profile docker.'],
  'dotnet-sdk': ['The project SDK may be unavailable or SDK selection failed.', 'Check global.json and dotnet --list-sdks; install a compatible SDK using official instructions.', 'Run devdoctor verify --profile dotnet.'],
  'gradle-wrapper': ['The Gradle wrapper files may be incomplete.', 'Restore missing files from the trusted project repository. Do not download or execute an untrusted wrapper.', 'Run devdoctor verify --profile gradle.'],
};

export function explainIssue(id, check) {
  const entry = Object.hasOwn(issues, id) ? issues[id] : undefined;
  if (!entry && !check) return undefined;
  const [cause, solution, verification] = entry || ['Cause requires further investigation.', check.hint || 'Review the diagnostic result and the tool documentation.', 'Repeat devdoctor verify with the appropriate profile.'];
  const commands = id === 'JAVA_HOME' ? (process.platform === 'win32'
    ? ["$env:JAVA_HOME = 'C:\\path\\to\\jdk'", '$env:Path = "$env:JAVA_HOME\\bin;$env:Path"', 'java -version', 'javac -version']
    : ['export JAVA_HOME=/path/to/jdk', 'export PATH="$JAVA_HOME/bin:$PATH"', 'java -version', 'javac -version'])
    : id === 'git-identity' ? ['git config --local user.name "Your name"', 'git config --local user.email "you@example.com"']
      : id === 'python-venv' ? ['devdoctor fix python-venv --dry-run', 'devdoctor fix python-venv', process.platform === 'win32' ? '.\\.venv\\Scripts\\Activate.ps1' : '. .venv/bin/activate'] : [];
  const runtime = ['PATH', 'JAVA_HOME', 'java-toolchain', 'maven-project-java', 'node-engine', 'node-version-file'].includes(id);
  if (runtime) commands.push(`devdoctor fix ${id} --dry-run`, 'devdoctor verify --repaired');
  return { id, severity: check?.status || 'unknown', evidence: check?.detail || 'No current finding supplied', likelyCause: cause, solution, commands, verification,
    supportedPlatforms: ['Windows', 'Linux', 'macOS'], remediation: id === 'python-venv' || runtime ? 'Conditional project-local repair' : 'Manual guidance', permissions: id === 'python-venv' || runtime ? 'Write access to selected project' : 'Depends on the manual action', sideEffects: id === 'python-venv' ? 'Creates .venv and bootstraps bundled pip; no project dependencies installed' : runtime ? 'Creates a project-specific repair file; applies only to child processes' : 'Review manual changes before applying', recovery: id === 'python-venv' ? 'Inspect and remove only the newly created .venv if needed.' : runtime ? 'Remove the corresponding .devdoctor repair file.' : 'Keep a record of configuration changes so they can be reversed.' };
}

function existsEvenLink(name) {
  try { fs.lstatSync(name); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

export function planRemediation(id, { dir, run, env = process.env, platform = process.platform }) {
  const blocked = reason => ({ id, status: 'unavailable', reason });
  if (id !== 'python-venv') return blocked('No safe automated repair is implemented for this issue; use explain for manual guidance.');
  dir = fs.realpathSync(dir);
  const target = path.join(dir, '.venv');
  if (!['win32', 'linux', 'darwin'].includes(platform)) return blocked('Unsupported platform.');
  if (!['pyproject.toml', 'requirements.txt', 'setup.py', 'setup.cfg'].some(file => fs.statSync(path.join(dir, file), { throwIfNoEntry: false })?.isFile())) return blocked('Select a Python project first.');
  if (existsEvenLink(target)) return blocked('The .venv path already exists; existing environments are never overwritten.');
  if (env.VIRTUAL_ENV || env.CONDA_PREFIX) return blocked('An environment is already configured; deactivate it before creating another.');
  const python = findPython(run, platform, env);
  const executable = python.metadata?.executable;
  if (!executable || !path.isAbsolute(executable) || !fs.statSync(executable, { throwIfNoEntry: false })?.isFile() || python.metadata.prefix !== python.metadata.basePrefix) return blocked('A usable base Python 3 interpreter is required.');
  const requirement = projectRequirement(dir, python.metadata.version);
  if (requirement.status === 'warn') return blocked(requirement.detail);
  const pin = versionPin(dir, python.metadata.version);
  if (pin.status === 'warn') return blocked(pin.detail);
  return { id, status: 'ready', target, command: [executable, '-I', '-m', 'venv', target], permissions: 'Project write access', sideEffects: 'Creates .venv with the bundled Python interpreter and pip; no project dependencies installed.', recovery: 'Inspect and remove only the newly created .venv directory if you choose to undo this operation.' };
}

export async function executeRemediation(plan, { run, confirm, platform = process.platform }) {
  if (plan.status !== 'ready') return { status: 'unavailable', detail: plan.reason };
  if (plan.id !== 'python-venv' || !path.isAbsolute(plan.target) || path.basename(plan.target) !== '.venv' ||
      !Array.isArray(plan.command) || !path.isAbsolute(plan.command[0] || '') || plan.command.length !== 5 ||
      plan.command[1] !== '-I' || plan.command[2] !== '-m' || plan.command[3] !== 'venv' || plan.command[4] !== plan.target) {
    return { status: 'unavailable', detail: 'Invalid repair plan.' };
  }
  if (!await confirm(plan)) return { status: 'cancelled', detail: 'No changes made.' };
  try { fs.mkdirSync(plan.target); } catch { return { status: 'failed', detail: 'Could not reserve a new .venv directory; no existing path was overwritten.' }; }
  const [executable, ...args] = plan.command;
  try {
    const created = run(executable, args, { cwd: path.dirname(plan.target), timeout: 120000 });
    if (commandFailure(created)) return { status: 'failed', detail: 'Python virtual environment creation failed.', recovery: plan.recovery };
    const python = path.join(plan.target, platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
    const metadata = run(python, ['-I', '-c', metadataScript], { timeout: 20000, cwd: path.dirname(plan.target) });
    const pip = run(python, ['-I', '-m', 'pip', '--version'], { timeout: 20000, cwd: path.dirname(plan.target) });
    const canonical = value => {
      const resolved = path.normalize(fs.realpathSync.native(value));
      return platform === 'win32' ? resolved.toLowerCase() : resolved;
    };
    const failures = [];
    const metadataFailure = commandFailure(metadata);
    const pipFailure = commandFailure(pip);
    if (metadataFailure) failures.push(`Interpreter: ${metadataFailure}`);
    else if (canonical(JSON.parse(metadata.stdout).prefix) !== canonical(plan.target)) failures.push('Interpreter prefix does not match the new environment');
    if (pipFailure) failures.push(`pip: ${pipFailure}`);
    else if (!/^pip\s+\S+/m.test(pip.stdout || '')) failures.push('pip version could not be read');
    if (!fs.existsSync(path.join(plan.target, 'pyvenv.cfg'))) failures.push('Missing pyvenv.cfg');
    const verified = failures.length === 0;
    return verified ? { status: 'resolved', detail: 'Virtual environment created, its interpreter and pip verified. Activate .venv before running project commands.', recovery: plan.recovery }
      : { status: 'failed', detail: `Creation finished but verification did not pass: ${failures.join('; ')}.`, recovery: plan.recovery };
  } catch { return { status: 'failed', detail: 'Creation or verification failed.', recovery: plan.recovery }; }
}

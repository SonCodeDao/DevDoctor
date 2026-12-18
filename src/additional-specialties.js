import path from 'node:path';
import { commandFailure, finding, readTextFile } from './check-utils.js';

export const databasePorts = { postgres: 5432, mysql: 3306, redis: 6379, sqlserver: 1433 };

export async function checkDatabase(service, probe, required = false) {
  const port = databasePorts[service];
  const states = await Promise.all([probe(port, '127.0.0.1'), probe(port, '::1')]);
  const id = `database-${service}`;
  if (states.includes('open')) return finding(id, 'info', `Local TCP listener on ${port}; database identity and authentication not verified`);
  if (states.every(state => state === 'closed')) return finding(id, required ? 'warn' : 'info', `No loopback listener on ${port}`, `If ${service} should be local, start its intended service or verify its configured port.`);
  return finding(id, 'info', `Local port ${port} probe inconclusive`);
}

export function scanDotnet(dir, run) {
  const r = run('dotnet', ['--list-sdks'], { cwd: dir });
  const failure = commandFailure(r);
  if (failure) return [finding('dotnet', 'warn', failure, 'Install the SDK required by the project from the official .NET download page.')];
  const installed = (r.stdout || '').split(/\r?\n/).map(line => /^\s*(\d+\.\d+\.\d+(?:-[\w.-]+)?)\s+\[/.exec(line)?.[1]).filter(Boolean);
  if (!installed.length) return [finding('dotnet', 'warn', 'No installed .NET SDK detected', 'Install an SDK, not only a runtime.')];
  const selection = run('dotnet', ['--version'], { cwd: dir });
  const selected = (selection.stdout || '').trim();
  const ok = !commandFailure(selection) && /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(selected);
  return [finding('dotnet', 'pass', `${installed.length} installed .NET SDK(s): ${installed.slice(0, 8).join(', ')}${installed.length > 8 ? ', …' : ''}`), ok
    ? finding('dotnet-sdk', 'pass', `SDK ${selected} selected for project directory`)
    : finding('dotnet-sdk', 'warn', 'Could not select an SDK for this project', 'Review global.json and installed SDKs using dotnet --list-sdks; install a compatible SDK or review roll-forward settings.')];
}

export function scanGradle(dir, platform, exists, read = readTextFile) {
  const script = platform === 'win32' ? 'gradlew.bat' : 'gradlew';
  const files = [script, 'gradle/wrapper/gradle-wrapper.jar', 'gradle/wrapper/gradle-wrapper.properties'];
  const missing = files.filter(file => !exists(path.join(dir, file)));
  if (missing.length === files.length && !exists(path.join(dir, platform === 'win32' ? 'gradlew' : 'gradlew.bat'))) {
    return [finding('gradle-wrapper', 'info', 'No Gradle wrapper files detected', 'If the project uses Gradle, use its trusted wrapper or install the required Gradle version.')];
  }
  if (missing.length) return [finding('gradle-wrapper', 'warn', `Missing ${missing.join(', ')}`, 'Restore missing wrapper files from the trusted project repository.')];
  const checks = [finding('gradle-wrapper', 'pass', 'Platform script, wrapper JAR and properties exist')];
  try {
    const text = read(path.join(dir, files[2]));
    const version = /^\s*distributionUrl\s*=\s*[^\r\n]*\/gradle-(\d+(?:\.\d+)+)-(?:bin|all)\.zip\s*$/m.exec(text || '')?.[1];
    checks.push(version ? finding('gradle-distribution', 'info', `Wrapper declares Gradle ${version}; distribution not downloaded or executed`)
      : finding('gradle-distribution', 'info', 'Could not determine wrapper distribution version', 'Inspect the distribution URL in the trusted wrapper properties.'));
  } catch { checks.push(finding('gradle-distribution', 'info', 'Could not safely read Gradle wrapper properties')); }
  return checks;
}

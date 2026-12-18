import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const scenarios = {
  java: {
    files: { 'pom.xml': '<project><properties><maven.compiler.release>21</maven.compiler.release></properties></project>' },
    pass: ['java', 'javac', 'mvn', 'JAVA_HOME', 'java-toolchain', 'maven-java', 'maven-project-java'],
  },
  node: {
    files: { 'package.json': JSON.stringify({ engines: { node: '>=22.11.0' } }), 'package-lock.json': '{}' },
    pass: ['node', 'npm', 'node-project', 'node-engine', 'node-lockfiles'],
  },
  python: {
    files: { 'pyproject.toml': '[project]\nrequires-python = ">=3.12,<4"\n' },
    pass: ['python', 'pip', 'python-requires'],
  },
  docker: {
    files: { 'compose.yaml': 'services: {}\n' },
    pass: ['docker', 'docker-compose', 'docker-engine'],
  },
};

const selected = process.argv.slice(2);
assert.ok(selected.length && selected.every(name => Object.hasOwn(scenarios, name)), 'Specify one or more smoke profiles: java, node, python, docker');

for (const name of selected) {
  const scenario = scenarios[name];
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'devdoctor-smoke-'));
  try {
    for (const [file, content] of Object.entries(scenario.files)) fs.writeFileSync(path.join(directory, file), content);
    const command = spawnSync(process.execPath, [cli, 'scan', '--project', directory, '--port', '65535', '--port', '65534', '--json'], { encoding: 'utf8', timeout: 60000 });
    assert.ok(!command.error && [0, 1].includes(command.status), `${name} CLI failed: ${command.stderr}`);
    const report = JSON.parse(command.stdout);
    assert.deepEqual(report.profiles, [name]);
    const checks = new Map(report.checks.map(check => [check.id, check]));
    for (const id of scenario.pass) assert.equal(checks.get(id)?.status, 'pass', `${name}: ${id}: ${checks.get(id)?.detail || 'missing check'}`);
    assert.ok(checks.has('tcp:65535') && checks.has('tcp:65534'), 'Both requested ports should be checked');
    const counts = { pass: 0, warn: 0, info: 0 };
    for (const check of report.checks) counts[check.status]++;
    assert.deepEqual(report.summary, counts);
    assert.equal(command.status, counts.warn ? 1 : 0);
    console.log(`${name} live smoke passed (${scenario.pass.length} expected successful diagnostics)`);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

import { performance } from 'node:perf_hooks';
import { checkTool, checkJavaHome, checkPath, checkPort } from '../src/diagnostics.js';
import { checkMavenProject } from '../src/maven-project.js';
import { checkDatabase } from '../src/additional-specialties.js';
import { planRemediation } from '../src/remediation.js';

const cases = [
  ['missing JAVA_HOME', 'info', () => checkJavaHome(undefined, 'linux')],
  ['invalid JAVA_HOME', 'warn', () => checkJavaHome('/jdk', 'linux', () => false)],
  ['missing executable', 'warn', () => checkTool('java', [], '', () => ({ error: { code: 'ENOENT' } }))],
  ['valid executable', 'pass', () => checkTool('java', [], '', () => ({ status: 0, stdout: 'java 21' }))],
  ['invalid PATH', 'warn', () => checkPath({ PATH: '/bin::relative' }, 'linux', () => true)],
  ['valid PATH', 'pass', () => checkPath({ PATH: '/bin:/usr/bin' }, 'linux', () => true)],
  ['older project compiler', 'warn', () => checkMavenProject('/project', 17, 17, () => '<project><properties><maven.compiler.release>21</maven.compiler.release></properties></project>')],
  ['occupied port', 'warn', () => checkPort(8080, () => 'open')],
  ['missing database listener', 'warn', () => checkDatabase('postgres', () => 'closed', true)],
  ['unsupported remediation', 'unavailable', () => planRemediation('PATH', { dir: process.cwd(), run: () => { throw new Error('Unexpected execution'); } })],
];
const results = [];
for (const [scenario, expected, execute] of cases) {
  const start = performance.now();
  const actual = (await execute()).status;
  results.push({ scenario, expected, actual, matched: actual === expected, milliseconds: Number((performance.now() - start).toFixed(3)) });
}
console.log(JSON.stringify({ methodology: 'Deterministic simulated inputs; no host modifications or real downloads', matched: results.filter(result => result.matched).length, total: results.length, results }, null, 2));
if (results.some(result => !result.matched)) process.exitCode = 1;

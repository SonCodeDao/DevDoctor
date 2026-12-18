import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { cleanPath, planRuntimeRepair, executeRuntimeRepair, repairedEnvironment } from '../src/runtime-repair.js';

test('PATH repair removes only empty and duplicate entries', () => {
  assert.equal(cleanPath('/bin::/bin:relative:/missing', 'linux'), '/bin:relative:/missing');
  assert.equal(cleanPath('C:\\Tools;;c:\\tools;D:\\missing', 'win32'), 'C:\\Tools;D:\\missing');
});
test('PATH plan writes no file before confirmation and leaves the original environment intact', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devdoctor-path-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const original = { PATH: ['/bin', '', '/bin', '/unavailable'].join(path.delimiter) };
  const plan = planRuntimeRepair('PATH', { dir, env: original });
  assert.equal(plan.status, 'ready'); assert.equal(fs.existsSync(plan.target), false);
  assert.equal((await executeRuntimeRepair(plan, { confirm: async () => true })).status, 'resolved');
  assert.equal(repairedEnvironment(dir, original).PATH, ['/bin', '/unavailable'].join(path.delimiter));
  assert.match(original.PATH, /\/bin.*\/bin/);
});
test('verified project JDK and Node repairs are opt-in, non-overwriting and scoped to a child environment', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devdoctor-runtime-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const jdk = path.join(dir, 'jdk'), node = path.join(dir, 'node-home');
  fs.mkdirSync(path.join(jdk, 'bin'), { recursive: true }); fs.mkdirSync(node);
  const suffix = process.platform === 'win32' ? '.exe' : '';
  for (const name of ['java', 'javac']) fs.writeFileSync(path.join(jdk, 'bin', name + suffix), 'fixture');
  fs.writeFileSync(path.join(node, 'node' + suffix), 'fixture');
  fs.writeFileSync(path.join(dir, 'pom.xml'), '<project><properties><maven.compiler.release>21</maven.compiler.release></properties></project>');
  fs.writeFileSync(path.join(dir, 'package.json'), '{"engines":{"node":">=22"}}');
  const run = name => ({ status: 0, stdout: name.includes('javac') ? 'javac 21.0.1' : name.includes('node-home') ? 'v24.0.0' : 'openjdk version "21.0.1"' });
  const plan = planRuntimeRepair('JAVA_HOME', { dir, jdk, run });
  assert.equal(plan.status, 'ready');
  assert.equal((await executeRuntimeRepair(plan, { run, confirm: async () => false })).status, 'cancelled');
  assert.equal(fs.existsSync(plan.target), false);
  assert.equal((await executeRuntimeRepair(plan, { run, confirm: async () => true })).status, 'resolved');
  assert.equal((await executeRuntimeRepair(plan, { run, confirm: async () => true })).status, 'failed');
  const nodePlan = planRuntimeRepair('node-engine', { dir, nodeHome: node, run });
  assert.equal(nodePlan.status, 'ready');
  assert.equal((await executeRuntimeRepair(nodePlan, { run, confirm: async () => true })).status, 'resolved');
  const original = { PATH: '/missing', JAVA_HOME: '/old' };
  const env = repairedEnvironment(dir, original);
  assert.equal(env.JAVA_HOME, jdk); assert.match(env.PATH, /node-home/); assert.equal(original.JAVA_HOME, '/old');
  fs.unlinkSync(plan.target);
  assert.equal(planRuntimeRepair('JAVA_HOME', { dir, jdk, run: () => ({ status: 0, stdout: 'java version "17"' }) }).status, 'unavailable');
});

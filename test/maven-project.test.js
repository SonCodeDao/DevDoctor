import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkMavenProject } from '../src/maven-project.js';

const inspect = (xml, mavenJava, compilerJava) => checkMavenProject('/project', mavenJava, compilerJava, () => xml);
const property = (key, value) => `<${key}>${value}</${key}>`;
const pom = properties => `<project xmlns="http://maven.apache.org/POM/4.0.0"><properties>${properties}</properties></project>`;

test('POM compiler release supports local property references and warns for an older Maven Java', () => {
  const check = inspect(pom(property('java.version', '21') + property('maven.compiler.release', '${java.version}')), 17, 25);
  assert.equal(check.status, 'warn');
  assert.match(check.detail, /Java 21.*Maven Java 17 is older/);
  assert.match(check.hint, /JDK 21 or newer/);
});

test('POM source and target choose the highest declared level and normalize legacy Java 8', () => {
  assert.match(inspect(pom(property('maven.compiler.source', '1.8') + property('maven.compiler.target', '11')), 8).detail, /Java 11/);
  const check = inspect(pom(property('maven.compiler.release', '1.8')), undefined, 17);
  assert.equal(check.status, 'pass');
  assert.match(check.detail, /PATH javac 17/);
});

test('direct Maven compiler plugin configuration takes precedence over compiler property', () => {
  const xml = `<project><properties><maven.compiler.release>17</maven.compiler.release></properties>
    <build><plugins><plugin><artifactId>maven-compiler-plugin</artifactId>
    <configuration><release>21</release></configuration></plugin></plugins></build></project>`;
  const check = inspect(xml, 17);
  assert.equal(check.status, 'warn');
  assert.match(check.detail, /Java 21 \(compiler plugin release\)/);
});

test('Spring Boot parent java.version is recognized, generic java.version is inconclusive', () => {
  const xml = `<project><parent><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-parent</artifactId></parent>
    <properties><java.version>21</java.version></properties></project>`;
  assert.match(inspect(xml, 17).detail, /Spring Boot java.version/);
  assert.equal(inspect(pom(property('java.version', '21')), 17).status, 'info');
});

test('comments, profiles, plugin management and unrelated plugin configuration are ignored', () => {
  const xml = `<project><!-- <properties><maven.compiler.release>99</maven.compiler.release></properties> -->
    <profiles><profile><properties><maven.compiler.release>99</maven.compiler.release></properties></profile></profiles>
    <build><pluginManagement><plugins><plugin><artifactId>maven-compiler-plugin</artifactId><configuration><release>99</release></configuration></plugin></plugins></pluginManagement>
    <plugins><plugin><artifactId>unrelated</artifactId><configuration><release>99</release></configuration></plugin></plugins></build></project>`;
  assert.equal(inspect(xml, 17).status, 'info');
});

test('unresolved and cyclic property references, malformed XML, and DTDs remain inconclusive', () => {
  for (const xml of [
    pom(property('maven.compiler.release', '${parent.java}')),
    pom(property('maven.compiler.release', '${x}') + property('x', '${maven.compiler.release}')),
    '<project><properties></project>',
    '<!DOCTYPE project [<!ENTITY x SYSTEM "file:///secret">]><project><properties><maven.compiler.release>&x;</maven.compiler.release></properties></project>',
  ]) {
    const check = inspect(xml, 17);
    assert.equal(check.status, 'info');
    assert.doesNotMatch(JSON.stringify(check), /file:\/\/|secret/);
  }
});

test('valid POM with unknown compiler reports requirement without claiming compatibility', () => {
  const check = inspect(pom(property('maven.compiler.release', '21')));
  assert.equal(check.status, 'info');
  assert.match(check.detail, /Java 21.*compiler version unknown/);
});

test('real POM reads are bounded, missing files are informational, and oversized or malformed inputs are inconclusive', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devdoctor-pom-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const filename = path.join(root, 'pom.xml');
  assert.match(checkMavenProject(root, 17).detail, /No pom.xml/);
  fs.writeFileSync(filename, pom(property('maven.compiler.release', '21')));
  assert.equal(checkMavenProject(root, 17).status, 'warn');
  fs.writeFileSync(filename, Buffer.alloc(256 * 1024 + 1, 'x'));
  assert.match(checkMavenProject(root, 17).detail, /Could not safely/);
  fs.writeFileSync(filename, Buffer.from([0xff, 0xfe, 0x00]));
  assert.match(checkMavenProject(root, 17).detail, /Could not safely/);
});

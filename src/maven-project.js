import fs from 'node:fs';
import path from 'node:path';
import { SaxesParser } from 'saxes';

const maximumPomBytes = 256 * 1024;
const mavenNamespace = 'http://maven.apache.org/POM/4.0.0';

function readPom(filename) {
  const stat = fs.statSync(filename, { throwIfNoEntry: false });
  if (!stat) return undefined;
  if (!stat.isFile() || stat.size > maximumPomBytes) throw new Error('Unsupported POM file');
  const descriptor = fs.openSync(filename, 'r');
  try {
    const buffer = Buffer.alloc(maximumPomBytes + 1);
    let length = 0;
    while (length < buffer.length) {
      const bytes = fs.readSync(descriptor, buffer, length, buffer.length - length, null);
      if (!bytes) break;
      length += bytes;
    }
    if (length > maximumPomBytes) throw new Error('POM exceeds size limit');
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length));
  } finally {
    fs.closeSync(descriptor);
  }
}

function setScalar(map, key, value) {
  map.set(key, map.has(key) ? undefined : value);
}

function parsePom(xml) {
  const parser = new SaxesParser({ xmlns: true });
  const stack = [];
  const properties = new Map();
  const parent = new Map();
  const compilerPlugins = [];
  let rootNamespace;
  let plugin;
  const location = () => stack.map(element => element.name).join('/');

  parser.on('doctype', () => { throw new Error('DOCTYPE is unsupported'); });
  parser.on('opentag', tag => {
    if (!stack.length) {
      if (tag.local !== 'project' || !['', mavenNamespace].includes(tag.uri)) throw new Error('Not a Maven POM');
      rootNamespace = tag.uri;
    } else stack.at(-1).hasChildren = true;
    if (stack.length >= 128) throw new Error('POM nesting limit exceeded');
    stack.push({ name: tag.uri === rootNamespace ? tag.local : '', text: '', hasChildren: false });
    if (location() === 'project/build/plugins/plugin') plugin = new Map();
  });
  function collectText(text) {
    if (stack.length) stack.at(-1).text += text;
  }
  parser.on('text', collectText);
  parser.on('cdata', collectText);
  parser.on('closetag', () => {
    const element = stack.pop();
    const parentPath = location();
    if (element.name) {
      const value = element.hasChildren ? undefined : element.text.trim();
      if (parentPath === 'project/properties') setScalar(properties, element.name, value);
      if (parentPath === 'project/parent') setScalar(parent, element.name, value);
      if (plugin && parentPath === 'project/build/plugins/plugin') setScalar(plugin, element.name, value);
      if (plugin && parentPath === 'project/build/plugins/plugin/configuration') setScalar(plugin, `configuration.${element.name}`, value);
    }
    if (parentPath === 'project/build/plugins' && element.name === 'plugin') {
      if (plugin?.get('artifactId') === 'maven-compiler-plugin' &&
          (!plugin.has('groupId') || plugin.get('groupId') === 'org.apache.maven.plugins')) compilerPlugins.push(plugin);
      plugin = undefined;
    }
  });
  parser.write(xml).close();
  return { properties, parent, compilerPlugins };
}

function resolveMajor(value, properties) {
  const visited = new Set();
  while (typeof value === 'string') {
    const reference = /^\$\{([^{}]+)\}$/.exec(value);
    if (!reference) {
      const match = /^(?:1\.([1-8])|([1-9]\d*))$/.exec(value);
      const major = match && Number(match[1] || match[2]);
      return Number.isSafeInteger(major) && major > 0 ? major : undefined;
    }
    const key = reference[1];
    if (visited.has(key)) return undefined;
    visited.add(key);
    value = properties.get(key);
  }
}

function declaredJava(xml) {
  const { properties, parent, compilerPlugins } = parsePom(xml);
  if (compilerPlugins.length > 1) return undefined;
  const plugin = compilerPlugins[0] || new Map();
  const setting = name => plugin.has(`configuration.${name}`)
    ? { label: `compiler plugin ${name}`, value: plugin.get(`configuration.${name}`) }
    : properties.has(`maven.compiler.${name}`)
      ? { label: `maven.compiler.${name}`, value: properties.get(`maven.compiler.${name}`) }
      : undefined;
  const release = setting('release');
  const settings = release ? [release] : ['source', 'target'].map(setting).filter(Boolean);
  if (!settings.length && parent.get('groupId') === 'org.springframework.boot' &&
      parent.get('artifactId') === 'spring-boot-starter-parent' && properties.has('java.version')) {
    settings.push({ label: 'Spring Boot java.version', value: properties.get('java.version') });
  }
  const resolved = settings.map(({ label, value }) => ({ label, major: resolveMajor(value, properties) }));
  if (!resolved.length || resolved.some(setting => setting.major === undefined)) return undefined;
  return resolved.reduce((highest, setting) => setting.major > highest.major ? setting : highest);
}

export function checkMavenProject(dir, mavenJava, compilerJava, read = readPom) {
  const id = 'maven-project-java';
  const finding = (status, detail, hint = '') => ({ id, status, detail, hint });
  let requirement;
  try {
    const xml = read(path.join(dir, 'pom.xml'));
    if (xml === undefined) return finding('info', 'No pom.xml found in the selected project');
    requirement = declaredJava(xml);
  } catch {
    return finding('info', 'Could not safely read or parse pom.xml', 'Check that the POM is valid UTF-8 XML and no larger than 256 KiB.');
  }
  if (!requirement) {
    return finding('info', 'No supported direct Java compiler requirement could be resolved',
      'Check parent POMs, profiles, plugin executions and Maven toolchains for the effective requirement.');
  }
  const { label, major } = requirement;
  const declared = `pom.xml declares Java ${major} (${label})`;
  const installed = mavenJava ?? compilerJava;
  const origin = mavenJava !== undefined ? 'Maven Java' : 'PATH javac';
  if (installed === undefined) return finding('info', `${declared}; compiler version unknown`);
  if (installed < major) {
    return finding('warn', `${declared}; ${origin} ${installed} is older`,
      `Select a JDK ${major} or newer through JAVA_HOME, PATH or Maven toolchains; verify the project's effective configuration.`);
  }
  return finding('pass', `${declared}; ${origin} ${installed} meets the numeric minimum`);
}

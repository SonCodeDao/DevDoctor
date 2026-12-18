#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { scan, version, profiles } from './diagnostics.js';
const help = `DevDoctor ${version}\nLocal developer environment diagnostics\n\nUsage: devdoctor scan [--json] [--port 8080] [--project PATH] [--profile all|auto|java|node]\n       devdoctor --help\n       devdoctor --version\n\nProfiles: all (default), auto (detect project markers), java (Java, Maven and Tomcat), node (Node.js and npm).\nRuns fixed version commands, local environment checks and TCP probes. No automatic fixes.\nExit codes: 0 = scan completed, 1 = warnings, 2 = invalid usage/error.`;
async function main(args) {
  if (args.length === 1 && ['--version', '-v'].includes(args[0])) { console.log(version); return; }
  if (!args.length || args.includes('--help') || args.includes('-h')) { console.log(help); return; }
  if (args[0] !== 'scan') throw new Error('Unknown command. Use --help.');
  let json = false, port = 8080, dir = process.cwd(), profile = 'all';
  for (let i = 1; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--json') json = true;
    else if (arg === '--profile') {
      profile = args[++i];
      if (!profiles.includes(profile)) throw new Error('Profile must be all, auto, java, or node.');
    }
    else if (arg === '--port') {
      const raw = args[++i];
      if (!/^\d+$/.test(raw || '') || Number(raw) < 1 || Number(raw) > 65535) throw new Error('Port must be 1–65535.');
      port = Number(raw);
    } else if (arg === '--project') {
      const value = args[++i];
      if (!value || value.startsWith('--')) throw new Error('--project requires a directory.');
      dir = path.resolve(value);
      if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw new Error('Project path must be an existing directory.');
    } else throw new Error(`Unknown option: ${arg}`);
  }
  const report = await scan({ dir, port, profile });
  if (json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`\nDevDoctor ${report.version} | ${report.platform}\n`);
    for (const c of report.checks) {
      console.log(`${c.status.toUpperCase().padEnd(5)} ${c.id.padEnd(15)} ${c.detail}`);
      if (c.hint && c.status === 'warn') console.log(`      → ${c.hint}`);
    }
    console.log(`\n${report.summary.pass} passed · ${report.summary.warn} warnings · ${report.summary.info} informational\n`);
  }
  process.exitCode = report.summary.warn ? 1 : 0;
}
main(process.argv.slice(2)).catch(err => { console.error(`DevDoctor: ${err.message}`); process.exitCode = 2; });

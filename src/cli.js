#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { scan } from './diagnostics.js';
const help = `DevDoctor 0.1.0\nLocal developer environment diagnostics\n\nUsage: devdoctor scan [--json] [--port 8080] [--project PATH]\n       devdoctor --help\n\nRuns fixed version commands and local TCP probes. No automatic fixes.\nExit codes: 0 = scan completed, 1 = warnings, 2 = invalid usage/error.`;
async function main(args) {
  if (!args.length || args.includes('--help') || args.includes('-h')) { console.log(help); return; }
  if (args[0] !== 'scan') throw new Error('Unknown command. Use --help.');
  let json = false, port = 8080, dir = process.cwd();
  for (let i = 1; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--json') json = true;
    else if (arg === '--port') {
      const raw = args[++i];
      if (!/^\d+$/.test(raw || '') || Number(raw) < 1 || Number(raw) > 65535) throw new Error('Port must be 1–65535.');
      port = Number(raw);
    } else if (arg === '--project') {
      const value = args[++i];
      if (!value || value.startsWith('--')) throw new Error('--project requires a directory.');
      dir = path.resolve(value);
      if (!fs.statSync(dir).isDirectory()) throw new Error('Project path must be a directory.');
    } else throw new Error(`Unknown option: ${arg}`);
  }
  const report = await scan({ dir, port });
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

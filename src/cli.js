#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { scan, version, profiles, runVersion } from './diagnostics.js';
import { explainIssue, planRemediation, executeRemediation } from './remediation.js';
import { createInterface } from 'node:readline/promises';
const help = `DevDoctor ${version}\nLocal developer environment diagnostics\n\nUsage: devdoctor scan [--json] [--verbose] [--port 8080] [--project PATH] [--profile ${profiles.join('|')}]\n       devdoctor --help\n       devdoctor --version\n\nRepeat --port to check multiple local TCP ports. The default port is 8080.\nProfiles:\n  auto     Detect project type(s); fall back to general checks (default)\n  general  Git, PATH, project markers, and loopback ports\n  all      Run every specialty\n  java     Java, Maven, Tomcat and local POM requirements\n  node     Node.js, package manager and package.json requirements\n  python   Python interpreter, pip, virtual environment and project requirements\n  docker   Docker CLI, Compose and local Engine connectivity\n\nExit codes: 0 = scan completed without warnings, 1 = warnings, 2 = invalid usage/error.`;
async function main(args) {
  if (args.length === 1 && ['--version', '-v'].includes(args[0])) { console.log(version); return; }
  if (!args.length || args.includes('--help') || args.includes('-h')) { console.log(`${help}\n\nTroubleshooting:\n  devdoctor explain <issue-id> [--project PATH]\n  devdoctor fix <issue-id> [--dry-run] [--project PATH]\n  devdoctor fix --all --dry-run [--project PATH]\n  devdoctor verify [scan options]\n\nAdditional profiles: dotnet, gradle, database.\nDatabase: --database postgres|mysql|redis|sqlserver checks an expected local service.`); return; }
  if (!['scan', 'verify', 'explain', 'fix'].includes(args[0])) throw new Error('Unknown command. Use --help.');
  const command = args[0];
  const issue = ['explain', 'fix'].includes(command) ? args[1] : undefined;
  if (['explain', 'fix'].includes(command) && (!issue || (issue.startsWith('--') && issue !== '--all'))) throw new Error('An issue ID or --all is required.');
  let json = false, verbose = false, dir = process.cwd(), profile = 'auto', dryRun = false, database;
  const ports = [];
  for (let i = issue ? 2 : 1; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--json') json = true;
    else if (arg === '--verbose') verbose = true;
    else if (arg === '--dry-run' && command === 'fix') dryRun = true;
    else if (arg === '--database') { database = args[++i]; if (!database) throw new Error('--database requires a service.'); }
    else if (arg === '--profile') {
      profile = args[++i];
      if (!profiles.includes(profile)) throw new Error(`Profile must be one of: ${profiles.join(', ')}.`);
    }
    else if (arg === '--port') {
      const raw = args[++i];
      if (!/^\d+$/.test(raw || '') || Number(raw) < 1 || Number(raw) > 65535) throw new Error('Port must be 1–65535.');
      ports.push(Number(raw));
    } else if (arg === '--project') {
      const value = args[++i];
      if (!value || value.startsWith('--')) throw new Error('--project requires a directory.');
      dir = path.resolve(value);
      if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw new Error('Project path must be an existing directory.');
    } else throw new Error(`Unknown option: ${arg}`);
  }
  if (command === 'explain') {
    const report = await scan({ dir, profile, ports: ports.length ? ports : [8080], database });
    const explanation = explainIssue(issue, report.checks.find(check => check.id === issue));
    if (!explanation) throw new Error('Unknown issue ID. Use a check ID from devdoctor scan.');
    if (json) console.log(JSON.stringify(explanation, null, 2));
    else for (const [key, value] of Object.entries(explanation)) console.log(`${key}: ${value}`);
    return;
  }
  if (command === 'fix') {
    if (issue === '--all') {
      if (!dryRun) throw new Error('Bulk repair is preview-only. Choose an individual issue.');
      const report = await scan({ dir, profile, ports: ports.length ? ports : [8080], database });
      const plan = planRemediation('python-venv', { dir, run: runVersion });
      console.log(JSON.stringify({ repair: plan, manual: report.checks.filter(check => check.status === 'warn' && check.id !== 'python-venv').map(check => explainIssue(check.id, check)) }, null, 2));
      process.exitCode = report.summary.warn ? 1 : 0; return;
    }
    const plan = planRemediation(issue, { dir, run: runVersion });
    console.log(JSON.stringify(plan, null, 2));
    if (dryRun) { process.exitCode = plan.status === 'ready' ? 0 : 1; return; }
    if (plan.status !== 'ready') { process.exitCode = 1; return; }
    const confirm = async () => {
      if (!process.stdin.isTTY || !process.stdout.isTTY) return false;
      const ui = createInterface({ input: process.stdin, output: process.stdout });
      try { return (await ui.question('Apply this repair? Type yes to confirm: ')).trim() === 'yes'; }
      finally { ui.close(); }
    };
    const outcome = await executeRemediation(plan, { run: runVersion, confirm });
    console.log(JSON.stringify(outcome, null, 2)); process.exitCode = outcome.status === 'resolved' ? 0 : 1; return;
  }
  const report = await scan({ dir, ports: ports.length ? ports : [8080], profile, database });
  if (json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`\nDevDoctor ${report.version} | ${report.platform} | ${report.profiles.join(', ')}\n`);
    const width = Math.max(15, ...report.checks.map(check => check.id.length));
    for (const c of report.checks) {
      console.log(`${c.status.toUpperCase().padEnd(5)} ${c.id.padEnd(width)} ${c.detail}`);
      if (c.hint && (c.status === 'warn' || verbose)) console.log(`      → ${c.hint}`);
    }
    console.log(`\n${report.summary.pass} passed · ${report.summary.warn} warnings · ${report.summary.info} informational\n`);
  }
  process.exitCode = report.summary.warn ? 1 : 0;
}
main(process.argv.slice(2)).catch(err => { console.error(`DevDoctor: ${err.message}`); process.exitCode = 2; });

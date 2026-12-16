#!/usr/bin/env node
// Manages the worker's agent CLI accounts. Run it as the agent user, with a terminal for login:
//
//   docker exec -it -u agent cadence-agent-worker cadence-auth login codex work
//   docker exec -it -u agent cadence-agent-worker cadence-auth status
//
//   <cli> is codex, agy, claude (Claude Code) or grok (Grok Build).
//   login   <cli> <name> [--api-key]         sign an account in (creates it), then register the Cadence MCP server
//   logout  <cli> <name>                     sign out, keep the account's settings
//   remove  <cli> <name>                     sign out and delete the account (not "default")
//   enable | disable <cli> <name>            take the account in or out of the balancing
//   set     <cli> <name> key=value...        priority=N  max-jobs=N (0: no limit)
//                                            projects=KEY,KEY  roles=dev,sm,...  (empty: all)
//   list                                     the accounts and their settings
//   status                                   the accounts with login, quota and active runs
//
// Credentials stay in the account's folder on the worker; Cadence only sees the capacity report.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { accountEnv, accountExists, clis, deleteAccount, listAccounts, loginState, prepareAccount, readSettings, realHome, specs, validName, writeSettings } from './accounts.mjs';

const roles = ['dev', 'po', 'ba', 'sm', 'bug-police', 'qc', 'tech-lead'];
const [command, cliArg, name, ...rest] = process.argv.slice(2);
const cli = cliArg === 'claude' ? 'claude-code' : cliArg;

function fail(message, code = 64) {
  console.error('cadence-auth: ' + message);
  process.exit(code);
}

function run(file, args, name, options = {}) {
  const result = spawnSync(file, args, { stdio: 'inherit', cwd: realHome, env: { ...process.env, ...accountEnv(cli, name) }, ...options });
  return result.status ?? 1;
}

function needAccount({ existing = true } = {}) {
  if (!clis.includes(cli)) fail('the CLI must be codex, agy, claude or grok');
  if (!validName(name)) fail('an account name is 1-32 characters: a-z, 0-9, - and _, starting with a letter or digit');
  if (existing && !accountExists(cli, name)) fail(`no account ${cli}/${name} (cadence-auth list)`, 66);
}

async function signedIn(cli, name) {
  const state = await loginState(cli, name, 20000);
  return state === true ? 'yes' : state === false ? 'no' : '?';
}

function table(rows) {
  const widths = rows[0].map((_, i) => Math.max(...rows.map(r => String(r[i]).length)));
  for (const row of rows) console.log(row.map((cell, i) => String(cell).padEnd(widths[i])).join('  ').trimEnd());
}

const percent = w => Number.isFinite(w?.remaining) ? Math.round(w.remaining) + '%' : '-';
const scope = a => [a.projects.length ? 'projects ' + a.projects.join(',') : '', a.roles.length ? 'roles ' + a.roles.join(',') : ''].filter(Boolean).join('; ') || 'all';

async function monitorAccounts() {
  try {
    const response = await fetch('http://127.0.0.1:7318/', { signal: AbortSignal.timeout(5000) });
    return (await response.json()).accounts ?? [];
  } catch {
    return null;
  }
}

if (process.getuid?.() === 0) fail('run as the agent user: docker exec -it -u agent cadence-agent-worker cadence-auth ...');

switch (command) {
  case 'login': {
    needAccount({ existing: false });
    prepareAccount(cli, name);
    // Codex alone takes an API key on stdin here; the others read theirs from the environment.
    const args = cli === 'codex' && rest.includes('--api-key') ? ['login', '--with-api-key'] : specs[cli].login;
    const status = run(specs[cli].bin, args, name);
    if (status !== 0) fail(`${cli} login for ${name} failed (exit ${status})`, status);
    if (process.env.CADENCE_MCP !== 'false') run('/usr/local/bin/cadence-mcp-setup', [cli, name], name, { env: process.env });
    console.log(`cadence-auth: ${cli}/${name} signed in. The capacity monitor picks it up within a minute.`);
    break;
  }
  case 'logout': {
    needAccount();
    process.exit(run(specs[cli].bin, specs[cli].logout, name));
  }
  case 'remove': {
    needAccount();
    if (name === 'default') fail('the default account cannot be removed; use logout or disable');
    run(specs[cli].bin, specs[cli].logout, name);
    deleteAccount(cli, name);
    console.log(`cadence-auth: ${cli}/${name} removed`);
    break;
  }
  case 'enable':
  case 'disable': {
    needAccount();
    writeSettings(cli, name, { ...readSettings(cli, name), enabled: command === 'enable' });
    console.log(`cadence-auth: ${cli}/${name} ${command}d`);
    break;
  }
  case 'set': {
    needAccount();
    const settings = readSettings(cli, name);
    if (!rest.length) fail('set needs key=value: priority, max-jobs, projects, roles');
    for (const pair of rest) {
      const [key, ...value] = pair.split('=');
      const v = value.join('=');
      const list = v.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
      if (key === 'priority' && /^-?\d{1,4}$/.test(v)) settings.priority = Number(v);
      else if (key === 'max-jobs' && /^\d{1,3}$/.test(v)) settings.maxJobs = Number(v);
      else if (key === 'projects' && list.every(p => /^[a-z0-9_-]{1,40}$/.test(p))) settings.projects = list;
      else if (key === 'roles' && list.every(r => roles.includes(r))) settings.roles = list;
      else fail(`bad setting '${pair}' (roles: ${roles.join(', ')})`);
    }
    writeSettings(cli, name, settings);
    console.log(`cadence-auth: ${cli}/${name} priority ${settings.priority}, max jobs ${settings.maxJobs || 'no limit'}, ${scope(settings)}`);
    break;
  }
  case 'list': {
    const rows = [['ACCOUNT', 'ENABLED', 'PRIORITY', 'MAX JOBS', 'SCOPE']];
    for (const a of listAccounts()) rows.push([a.key, a.enabled ? 'yes' : 'no', a.priority, a.maxJobs || '-', scope(a)]);
    table(rows);
    break;
  }
  case 'status': {
    const live = await monitorAccounts();
    const rows = [['ACCOUNT', 'ENABLED', 'SIGNED IN', '5H LEFT', 'WEEK LEFT', 'ACTIVE', 'STATE']];
    const now = Date.now();
    for (const a of listAccounts()) {
      const m = live?.find(x => x.cli === a.cli && x.name === a.name);
      const state = !a.enabled ? 'disabled' : m?.loggedIn === false ? 'signed out' : m?.blockedUntil > now ? 'paused until ' + new Date(m.blockedUntil).toISOString().slice(0, 16) + 'Z' : 'ready';
      rows.push([a.key, a.enabled ? 'yes' : 'no', await signedIn(a.cli, a.name), percent(m?.short), percent(m?.week), m?.active ?? '-', state]);
    }
    table(rows);
    if (!live) console.log('\nThe capacity monitor is not running (CADENCE_BALANCE=false?): no quota shown.');
    break;
  }
  default: {
    const usage = readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter(l => l.startsWith('//')).slice(0, 16);
    console.log(usage.map(l => l.replace(/^\/\/ ?/, '')).join('\n'));
    process.exit(command && !['help', '--help', '-h'].includes(command) ? 64 : 0);
  }
}

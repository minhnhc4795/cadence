#!/usr/bin/env node
// Manages the worker's agent CLI accounts. Run it as the agent user, with a terminal for login:
//
//   docker exec -it -u agent cadence-agent-worker cadence-auth login codex work
//   docker exec -it -u agent cadence-agent-worker cadence-auth status
//
//   login   <codex|agy> <name> [--api-key]   sign an account in (creates it), then register the Cadence MCP server
//   logout  <codex|agy> <name>               sign out, keep the account's settings
//   remove  <codex|agy> <name>               sign out and delete the account (not "default")
//   enable | disable <codex|agy> <name>      take the account in or out of the balancing
//   set     <codex|agy> <name> key=value...  priority=N  max-jobs=N (0: no limit)
//                                            projects=KEY,KEY  roles=dev,sm,...  (empty: all)
//   list                                     the accounts and their settings
//   status                                   the accounts with login, quota and active runs
//
// Credentials stay in the account's folder on the worker; Cadence only sees the capacity report.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, copyFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { accountEnv, accountHome, accountsRoot, clis, createHome, listAccounts, readSettings, realHome, validName, writeSettings } from './accounts.mjs';

const roles = ['dev', 'po', 'ba', 'sm', 'bug-police', 'qc', 'tech-lead'];
const [command, cli, name, ...rest] = process.argv.slice(2);

function fail(message, code = 64) {
  console.error('cadence-auth: ' + message);
  process.exit(code);
}

function run(file, args, name, options = {}) {
  const result = spawnSync(file, args, { stdio: 'inherit', cwd: realHome, env: { ...process.env, ...accountEnv(cli, name) }, ...options });
  return result.status ?? 1;
}

function needAccount({ existing = true } = {}) {
  if (!clis.includes(cli)) fail('the CLI must be codex or agy');
  if (!validName(name)) fail('an account name is 1-32 characters: a-z, 0-9, - and _, starting with a letter or digit');
  if (existing && name !== 'default' && !existsSync(accountHome(cli, name))) fail(`no account ${cli}/${name} (cadence-auth list)`, 66);
}

function signedIn(cli, name) {
  const args = cli === 'codex' ? ['login', 'status'] : ['login', '--status'];
  const result = spawnSync(cli, args, { stdio: 'ignore', cwd: realHome, env: { ...process.env, ...accountEnv(cli, name) }, timeout: 20000 });
  return result.status === 0 ? 'yes' : result.status === 1 ? 'no' : '?';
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
    const fresh = name !== 'default' && !existsSync(accountHome(cli, name));
    const home = name === 'default' ? realHome : createHome(cli, name);
    // A new Codex account starts from the default account's config (model, approvals), not its login.
    const config = join(realHome, '.codex', 'config.toml');
    if (cli === 'codex' && fresh && existsSync(config)) copyFileSync(config, join(home, '.codex', 'config.toml'));
    if (!existsSync(join(accountsRoot, cli, name, 'settings.json'))) writeSettings(cli, name, readSettings(cli, name));
    let status;
    if (cli === 'codex') {
      const apiKey = rest.includes('--api-key');
      status = run('codex', apiKey ? ['login', '--with-api-key'] : ['login', '--device-auth'], name, apiKey ? { stdio: ['inherit', 'inherit', 'inherit'] } : {});
    } else {
      status = run('agy', ['login', '--no-browser'], name);
    }
    if (status !== 0) fail(`${cli} login for ${name} failed (exit ${status})`, status);
    if (process.env.CADENCE_MCP !== 'false') run('/usr/local/bin/cadence-mcp-setup', [cli, name], name, { env: process.env });
    console.log(`cadence-auth: ${cli}/${name} signed in. The capacity monitor picks it up within a minute.`);
    break;
  }
  case 'logout': {
    needAccount();
    process.exit(run(cli, ['logout'], name));
  }
  case 'remove': {
    needAccount();
    if (name === 'default') fail('the default account cannot be removed; use logout or disable');
    run(cli, ['logout'], name);
    rmSync(join(accountsRoot, cli, name), { recursive: true, force: true });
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
      rows.push([a.key, a.enabled ? 'yes' : 'no', signedIn(a.cli, a.name), percent(m?.short), percent(m?.week), m?.active ?? '-', state]);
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

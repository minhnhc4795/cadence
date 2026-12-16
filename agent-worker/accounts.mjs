// Worker accounts: several logins per agent CLI, each in its own folder.
//
//   $CADENCE_ACCOUNTS_DIR/<cli>/<name>/settings.json   enabled, priority, maxJobs, projects, roles
//   $CADENCE_ACCOUNTS_DIR/<cli>/<name>/home/           the account's login and sessions
//
// Codex keeps everything in CODEX_HOME, so an account runs with CODEX_HOME=<home>/.codex.
// agy keeps everything in ~/.gemini, so an account runs with HOME=<home>.
// The account "default" is the CLI's own login in the agent's real HOME; it needs no folder,
// and its folder, when there is one, holds only settings.json.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const clis = ['codex', 'agy'];
export const realHome = process.env.HOME || '/home/agent';
export const accountsRoot = process.env.CADENCE_ACCOUNTS_DIR || join(realHome, '.cadence-accounts');
export const validName = name => typeof name === 'string' && /^[a-z0-9][a-z0-9_-]{0,31}$/.test(name);

const defaults = { enabled: true, priority: 0, maxJobs: 0, projects: [], roles: [] };

export function readSettings(cli, name) {
  let raw = {};
  try { raw = JSON.parse(readFileSync(join(accountsRoot, cli, name, 'settings.json'), 'utf8')); } catch {}
  const int = v => Number.isSafeInteger(v) ? v : undefined;
  const list = v => Array.isArray(v) ? v.filter(s => typeof s === 'string' && s).map(s => s.toLowerCase()) : undefined;
  return {
    enabled: raw.enabled !== false,
    priority: int(raw.priority) ?? defaults.priority,
    maxJobs: Math.max(0, int(raw.maxJobs) ?? defaults.maxJobs),
    projects: list(raw.projects) ?? [],
    roles: list(raw.roles) ?? [],
  };
}

export function writeSettings(cli, name, settings) {
  const dir = join(accountsRoot, cli, name);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, 'settings.json');
  writeFileSync(file + '.tmp', JSON.stringify({ ...defaults, ...settings }, null, 2) + '\n', { mode: 0o600 });
  renameSync(file + '.tmp', file);
}

export function accountHome(cli, name) {
  return name === 'default' ? realHome : join(accountsRoot, cli, name, 'home');
}

/** The environment a CLI of this account runs with, on top of the worker's own. */
export function accountEnv(cli, name) {
  if (name === 'default') return {};
  const home = accountHome(cli, name);
  return cli === 'codex' ? { CODEX_HOME: join(home, '.codex') } : { HOME: home };
}

/** Creates an account's home. agy runs with a different HOME, so caches and git config are shared from the real one. */
export function createHome(cli, name) {
  const home = accountHome(cli, name);
  if (cli === 'codex') {
    mkdirSync(join(home, '.codex'), { recursive: true, mode: 0o700 });
    return home;
  }
  mkdirSync(home, { recursive: true, mode: 0o700 });
  for (const entry of ['.cache', '.npm', '.bun', '.cargo']) {
    mkdirSync(join(realHome, entry), { recursive: true });
    if (!existsSync(join(home, entry))) symlinkSync(join(realHome, entry), join(home, entry));
  }
  for (const entry of ['.gitconfig', '.profile', '.bashrc']) {
    if (existsSync(join(realHome, entry)) && !existsSync(join(home, entry))) symlinkSync(join(realHome, entry), join(home, entry));
  }
  return home;
}

/** Every account of every CLI: "default" first, then the named ones in name order. */
export function listAccounts() {
  const accounts = [];
  for (const cli of clis) {
    let names = [];
    try {
      names = readdirSync(join(accountsRoot, cli), { withFileTypes: true })
        .filter(d => d.isDirectory() && validName(d.name) && d.name !== 'default' && existsSync(join(accountsRoot, cli, d.name, 'home')))
        .map(d => d.name).sort();
    } catch {}
    for (const name of ['default', ...names]) {
      accounts.push({ cli, name, key: cli + '/' + name, env: accountEnv(cli, name), ...readSettings(cli, name) });
    }
  }
  return accounts;
}

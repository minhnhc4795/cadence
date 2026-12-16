// Worker accounts: several logins per agent CLI, each in its own folder.
//
//   $CADENCE_ACCOUNTS_DIR/<cli>/<name>/settings.json   enabled, priority, maxJobs, projects, roles
//   $CADENCE_ACCOUNTS_DIR/<cli>/<name>/home/           the account's login and sessions
//
// Each CLI is pointed at the account's home its own way (specs below): Codex with CODEX_HOME,
// Claude Code with CLAUDE_CONFIG_DIR, agy and Grok Build, which have no such variable, with HOME.
// The account "default" is the CLI's own login in the agent's real HOME; it needs no folder,
// and its folder, when there is one, holds only settings.json.
import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * How each agent CLI keeps and manages its login.
 *   bin      the command
 *   dir      for a CLI with its own config variable: that variable and the folder under the account home
 *   login    a sign-in without a terminal. flow "device": it prints a URL and a one-time code to enter
 *            there; flow "code": it prints a URL, then reads the authorization code from stdin
 *   status   signed-in check: exit 0 = signed in, 1 = not (json: the field that says so); null = none known
 *   config   a file a new account copies from the default one (settings, never the login)
 * Grok Build's commands are taken from its documentation and not yet tried against an account.
 */
export const specs = {
  codex: { bin: 'codex', dir: ['CODEX_HOME', '.codex'], login: ['login', '--device-auth'], flow: 'device',
    logout: ['logout'], status: ['login', 'status'], config: '.codex/config.toml' },
  agy: { bin: 'agy', login: ['login', '--no-browser'], flow: 'code', logout: ['logout'], status: ['login', '--status'] },
  'claude-code': { bin: 'claude', dir: ['CLAUDE_CONFIG_DIR', '.claude'], login: ['auth', 'login'], flow: 'code',
    logout: ['auth', 'logout'], status: ['auth', 'status', '--json'], statusField: 'loggedIn', config: '.claude/settings.json' },
  grok: { bin: 'grok', login: ['login', '--device-auth'], flow: 'device', logout: ['logout'], status: null },
};

export const clis = Object.keys(specs);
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
  const home = accountHome(cli, name), dir = specs[cli].dir;
  return dir ? { [dir[0]]: join(home, dir[1]) } : { HOME: home };
}

/** Creates an account's home. A CLI run with a different HOME shares caches and git config with the real one. */
export function createHome(cli, name) {
  const home = accountHome(cli, name), dir = specs[cli].dir;
  if (dir) {
    mkdirSync(join(home, dir[1]), { recursive: true, mode: 0o700 });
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

/** Gets an account ready to sign in: its home, and for a new Codex account the default account's config.toml (not its login). */
export function prepareAccount(cli, name) {
  if (name !== 'default') {
    const fresh = !existsSync(accountHome(cli, name));
    const home = createHome(cli, name);
    const config = specs[cli].config;
    if (config && fresh && existsSync(join(realHome, config))) copyFileSync(join(realHome, config), join(home, config));
  }
  if (!existsSync(join(accountsRoot, cli, name, 'settings.json'))) writeSettings(cli, name, readSettings(cli, name));
}

export function accountExists(cli, name) {
  return name === 'default' || existsSync(accountHome(cli, name));
}

/** Deletes a named account's folder: its login, sessions and settings. */
export function deleteAccount(cli, name) {
  if (name === 'default' || !validName(name)) throw new Error('the default account cannot be removed');
  rmSync(join(accountsRoot, cli, name), { recursive: true, force: true });
}

/** Whether an account is signed in: true or false when the CLI says, null when it cannot tell. */
export function loginState(cli, name, timeout = 15000) {
  const spec = specs[cli];
  if (!spec.status) return Promise.resolve(null);
  return new Promise(resolve => {
    execFile(spec.bin, spec.status, { cwd: realHome, env: { ...process.env, ...accountEnv(cli, name) }, timeout }, (err, stdout) => {
      if (spec.statusField) {
        try { const v = JSON.parse(stdout)[spec.statusField]; return resolve(typeof v === 'boolean' ? v : null); } catch { return resolve(null); }
      }
      if (!err) return resolve(true);
      resolve(err.code === 1 ? false : null);
    });
  });
}

/** Whether the CLI is installed on this worker (on PATH); one built out, such as GROK=none, has no accounts. */
export function installed(cli) {
  return (process.env.PATH || '').split(':').some(dir => dir && existsSync(join(dir, specs[cli].bin)));
}

/** Every account of every installed CLI: "default" first, then the named ones in name order. */
export function listAccounts() {
  const accounts = [];
  for (const cli of clis.filter(installed)) {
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

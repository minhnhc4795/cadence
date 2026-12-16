// Account changes asked for on the board (Agent Accounts): the capacity monitor long-polls Cadence
// for commands, carries them out here, and reports each job's progress. Credentials never leave
// the worker: a login shows the provider's sign-in URL (Codex adds a one-time code) and agy then
// takes the authorization code the user pastes on the board.
import { spawn } from 'node:child_process';
import { accountEnv, accountExists, clis, deleteAccount, prepareAccount, readSettings, realHome, specs, validName, writeSettings } from './accounts.mjs';

const roles = ['dev', 'po', 'ba', 'sm', 'bug-police', 'qc', 'tech-lead'];
const LOGIN_MS = 15 * 60_000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plain = text => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '');

function api(path, init = {}) {
  const { CADENCE_URL, CADENCE_TOKEN } = process.env;
  return fetch(CADENCE_URL.replace(/\/$/, '') + path, {
    ...init,
    headers: { Authorization: 'Bearer ' + CADENCE_TOKEN, 'Content-Type': 'application/json', ...init.headers },
    redirect: 'error',
  });
}

async function report(jobId, state, details = {}) {
  try {
    await api('/api/v1/agent-accounts/jobs/' + encodeURIComponent(jobId), {
      method: 'POST', body: JSON.stringify({ state, ...details }), signal: AbortSignal.timeout(10000),
    });
  } catch { console.warn('Could not report account job', jobId); }
}

// Runs a CLI command for an account; resolves with its exit code and the tail of its output.
function runFor(cli, name, args, timeout = 30000) {
  return new Promise(resolve => {
    const proc = spawn(specs[cli].bin, args, { cwd: realHome, env: { ...process.env, ...accountEnv(cli, name) }, stdio: ['ignore', 'pipe', 'pipe'], timeout });
    let out = '';
    proc.stdout.on('data', d => { out = (out + d).slice(-2000); });
    proc.stderr.on('data', d => { out = (out + d).slice(-2000); });
    proc.on('error', () => resolve({ code: 127, out: cli + ' is not installed' }));
    proc.on('close', code => resolve({ code: code ?? 1, out: plain(out).trim() }));
  });
}

const lastLine = text => text.split('\n').map(l => l.trim()).filter(Boolean).at(-1) ?? '';

function validSettings(s) {
  const list = (v, ok) => Array.isArray(v) && v.every(x => typeof x === 'string' && ok(x));
  return s && typeof s.enabled === 'boolean' && Number.isSafeInteger(s.priority) && Math.abs(s.priority) <= 9999 &&
    Number.isSafeInteger(s.maxJobs) && s.maxJobs >= 0 && s.maxJobs <= 999 &&
    list(s.projects, p => /^[a-z0-9_-]{1,40}$/.test(p)) && list(s.roles, r => roles.includes(r));
}

export function startRemote({ refresh, reload }) {
  const { CADENCE_URL, CADENCE_TOKEN } = process.env;
  if (!CADENCE_URL || !CADENCE_TOKEN) return;
  // jobId -> the running login process.
  const logins = new Map();

  function login({ jobId, cli, name }) {
    // A first sign-in that does not finish leaves no empty account behind.
    const fresh = !accountExists(cli, name);
    prepareAccount(cli, name);
    const spec = specs[cli];
    // Its own process group: a CLI such as codex is a wrapper around a native binary, and killing
    // the wrapper alone would leave the sign-in running (and writing into the account) until it expires.
    const proc = spawn(spec.bin, spec.login, { cwd: realHome, env: { ...process.env, ...accountEnv(cli, name) }, stdio: ['pipe', 'pipe', 'pipe'], detached: true });
    proc.stop = why => {
      proc.stopped = why;
      try { process.kill(-proc.pid, 'SIGTERM'); } catch { proc.kill(); }
    };
    logins.set(jobId, proc);
    let out = '', shown = false;
    // Why the login was stopped on purpose, if it was.
    proc.stopped = '';
    const timer = setTimeout(() => proc.stop('The sign-in was not finished within 15 minutes.'), LOGIN_MS);
    const read = chunk => {
      out = (out + plain(String(chunk))).slice(-8000);
      if (shown) return;
      // The first https link the CLI prints is its sign-in page (Cadence shows known sign-in hosts only).
      const url = out.match(/https:\/\/[^\s'"<>]+/)?.[0];
      if (!url) return;
      if (spec.flow === 'device') {
        const code = out.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4,6}\b/)?.[0];
        const show = () => {
          if (shown) return;
          shown = true;
          void report(jobId, 'awaiting_user', {
            url, ...(code ? { userCode: code } : {}),
            message: code ? 'Open the link, sign in and enter the code.' : 'Open the link and sign in.',
          });
        };
        // The code may come a moment after the link; a CLI that prints none gets the link alone.
        if (code) show(); else if (!proc.showTimer) proc.showTimer = setTimeout(() => { read(''); show(); }, 3000);
      } else if (/paste|authori[sz]ation code|code here/i.test(out.slice(out.indexOf(url) + url.length))) {
        shown = true;
        void report(jobId, 'awaiting_code', { url, message: 'Open the link, sign in, then paste the code it shows (or the full callback URL).' });
      }
    };
    proc.stdout.on('data', read);
    proc.stderr.on('data', read);
    proc.stdin.on('error', () => {});
    proc.on('error', () => {});
    proc.on('close', async code => {
      clearTimeout(timer);
      clearTimeout(proc.showTimer);
      logins.delete(jobId);
      if (code === 0 && !proc.stopped) {
        if (process.env.CADENCE_MCP !== 'false') {
          await new Promise(r => spawn('/usr/local/bin/cadence-mcp-setup', [cli, name], { stdio: 'ignore' }).on('close', r).on('error', r));
        }
        await report(jobId, 'succeeded', { message: `${cli}/${name} is signed in.` });
        await refresh();
      } else {
        if (fresh) { try { deleteAccount(cli, name); } catch {} }
        await report(jobId, 'failed', { message: proc.stopped || lastLine(out) || `${cli} login stopped (exit ${code})` });
        await reload();
      }
    });
  }

  async function handle(c) {
    if (!clis.includes(c.cli) || !validName(c.name) || typeof c.jobId !== 'string') return;
    const proc = logins.get(c.jobId);
    if (c.action === 'code') {
      if (proc && typeof c.code === 'string' && !/\s/.test(c.code)) proc.stdin.write(c.code + '\n');
      return;
    }
    if (c.action === 'cancel') {
      if (proc) proc.stop('Cancelled');
      return;
    }
    try {
      if (c.action === 'login') return login(c);
      if (!accountExists(c.cli, c.name)) return report(c.jobId, 'failed', { message: `There is no account ${c.cli}/${c.name} on the worker.` });
      if (c.action === 'set') {
        if (!validSettings(c.settings)) return report(c.jobId, 'failed', { message: 'Invalid settings' });
        writeSettings(c.cli, c.name, { ...readSettings(c.cli, c.name), ...c.settings });
        await reload();
        return report(c.jobId, 'succeeded', { message: 'Saved' });
      }
      if (c.action === 'logout' || c.action === 'remove') {
        const { code, out } = await runFor(c.cli, c.name, specs[c.cli].logout);
        if (c.action === 'remove') deleteAccount(c.cli, c.name);
        else if (code !== 0) { await refresh(); return report(c.jobId, 'failed', { message: lastLine(out) || `logout failed (exit ${code})` }); }
        await refresh();
        return report(c.jobId, 'succeeded', { message: c.action === 'remove' ? 'Removed' : 'Signed out' });
      }
    } catch (e) {
      await report(c.jobId, 'failed', { message: String(e?.message || e).slice(0, 200) });
    }
  }

  (async function poll() {
    // A restarted dashboard has no capacity report yet: send one as soon as it answers again.
    let reconnected = true;
    for (;;) {
      try {
        const response = await api('/api/v1/agent-accounts/commands?wait=25', { signal: AbortSignal.timeout(40000) });
        // An older dashboard has no account commands: look again later.
        if (response.status === 404) { await sleep(300000); continue; }
        if (!response.ok) { reconnected = true; await sleep(15000); continue; }
        if (reconnected) { reconnected = false; void reload(); }
        const { commands = [] } = await response.json();
        for (const c of commands) void handle(c);
      } catch { reconnected = true; await sleep(10000); }
    }
  })();
}

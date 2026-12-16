// Worker accounts from the board: a command queue the agent worker long-polls, and the jobs it
// reports back. The worker holds every credential; this keeps only what the board shows, in
// memory. An authorization code typed on the board goes straight into a queued command and is
// dropped once the worker has taken it.
import crypto from 'node:crypto';
import type { Express, RequestHandler } from 'express';
import type {
  AccountCapacity,
  AccountJob,
  AccountJobAction,
  AccountJobState,
  AccountSettings,
  AgentAccountsState,
  AgentCapacity,
  AgentCliKind,
} from '../src/shared/types.ts';
import { AGENT_CLIS } from '../src/shared/usage.ts';
import { ACCOUNT_NAME_PATTERN, ACCOUNT_ROLES } from '../src/shared/workflow.ts';

type Cli = AgentCliKind;
type WorkerCommand =
  | { id: string; jobId: string; action: AccountJobAction; cli: Cli; name: string; settings?: AccountSettings }
  | { id: string; jobId: string; action: 'code'; cli: Cli; name: string; code: string }
  | { id: string; jobId: string; action: 'cancel'; cli: Cli; name: string };

// Sign-in pages a login may send the user to. A URL reported for anything else is dropped, so a
// stolen agent token cannot put a link of its choosing on the board.
const SIGN_IN_ORIGINS = [
  'https://auth.openai.com',
  'https://accounts.google.com',
  'https://claude.ai',
  'https://console.anthropic.com',
  'https://platform.claude.com',
  'https://accounts.x.ai',
  'https://auth.x.ai',
  'https://x.ai',
  'https://grok.com',
];
const ACTIVE: AccountJobState[] = ['queued', 'running', 'awaiting_user', 'awaiting_code'];
const PICKUP_MS = 60_000;
const KEEP_MS = 60 * 60_000;
const LOGIN_MS = 16 * 60_000;

export function parseAccountSettings(raw: unknown): AccountSettings | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  const list = (v: unknown, ok: (x: string) => boolean) =>
    Array.isArray(v) && v.length <= 50 && v.every((x) => typeof x === 'string' && ok(x.toLowerCase()))
      ? [...new Set((v as string[]).map((x) => x.toLowerCase()))]
      : null;
  const projects = list(s.projects ?? [], (p) => /^[a-z0-9_-]{1,40}$/.test(p));
  const roles = list(s.roles ?? [], (r) => ACCOUNT_ROLES.some((role) => role.id === r));
  const priority = s.priority ?? 0, maxJobs = s.maxJobs ?? 0;
  if (!projects || !roles || typeof s.enabled !== 'boolean') return null;
  if (!Number.isSafeInteger(priority) || Math.abs(priority as number) > 9999) return null;
  if (!Number.isSafeInteger(maxJobs) || (maxJobs as number) < 0 || (maxJobs as number) > 999) return null;
  return { enabled: s.enabled, priority: priority as number, maxJobs: maxJobs as number, projects, roles };
}

export function registerWorkerAccountRoutes(
  app: Express,
  deps: {
    requireWorkspaceAccess: RequestHandler;
    requireExternalAgentAuth: RequestHandler;
    capacity: () => { capacity: AgentCapacity | null; reportedAt: number };
  }
) {
  const jobs = new Map<string, AccountJob>();
  let commands: WorkerCommand[] = [];
  let waiters: (() => void)[] = [];
  let polling = 0;
  let polledAt = 0;

  const connected = () => polling > 0 || Date.now() - polledAt < 45_000;
  const update = (job: AccountJob, patch: Partial<AccountJob>) => Object.assign(job, patch, { updatedAt: Date.now() });

  function sweep() {
    const now = Date.now();
    for (const job of jobs.values()) {
      if (job.state === 'queued' && now - job.createdAt > PICKUP_MS) {
        update(job, { state: 'failed', message: 'The worker did not pick this up. Is it running with CADENCE_BALANCE=true?' });
        commands = commands.filter((c) => c.jobId !== job.id);
      } else if (ACTIVE.includes(job.state) && now - job.updatedAt > LOGIN_MS) {
        update(job, { state: 'failed', message: 'No word from the worker: the login timed out.' });
      } else if (!ACTIVE.includes(job.state) && now - job.updatedAt > KEEP_MS) {
        jobs.delete(job.id);
      }
    }
  }

  function enqueue(command: WorkerCommand) {
    commands.push(command);
    const wake = waiters;
    waiters = [];
    for (const w of wake) w();
  }

  const view = (): AgentAccountsState => {
    sweep();
    const { capacity, reportedAt } = deps.capacity();
    return {
      accounts: (capacity?.accounts ?? []) as AccountCapacity[],
      reportedAt,
      workerConnected: connected(),
      jobs: [...jobs.values()].sort((a, b) => b.createdAt - a.createdAt),
      now: Date.now(),
    };
  };

  app.get('/api/workspace/agent-accounts', deps.requireWorkspaceAccess, (_req, res) => {
    res.set('Cache-Control', 'no-store').json(view());
  });

  // Start an account change. A login names a new account or signs an existing one in again.
  app.post('/api/workspace/agent-accounts/jobs', deps.requireWorkspaceAccess, (req, res) => {
    const { action, cli, name } = req.body ?? {};
    if (!['login', 'logout', 'remove', 'set'].includes(action)) return void res.status(400).json({ error: 'Unknown action' });
    if (!AGENT_CLIS.includes(cli)) return void res.status(400).json({ error: 'Unknown agent CLI' });
    if (typeof name !== 'string' || !ACCOUNT_NAME_PATTERN.test(name)) {
      return void res.status(400).json({ error: 'An account name is 1-32 characters: a-z, 0-9, - and _, starting with a letter or digit' });
    }
    if (action === 'remove' && name === 'default') return void res.status(400).json({ error: 'The default account cannot be removed' });
    const settings = action === 'set' ? parseAccountSettings(req.body.settings) : undefined;
    if (action === 'set' && !settings) return void res.status(400).json({ error: 'Invalid account settings' });
    if (!connected()) return void res.status(503).json({ error: 'The agent worker is not connected, so it cannot take account changes.' });
    sweep();
    if ([...jobs.values()].some((j) => j.cli === cli && j.name === name && ACTIVE.includes(j.state))) {
      return void res.status(409).json({ error: `${cli}/${name} already has a change in progress` });
    }
    const now = Date.now();
    const job: AccountJob = { id: 'acct-' + crypto.randomUUID().slice(0, 8), action, cli, name, state: 'queued', createdAt: now, updatedAt: now };
    jobs.set(job.id, job);
    enqueue({ id: crypto.randomUUID(), jobId: job.id, action, cli, name, ...(settings ? { settings } : {}) });
    res.status(202).json({ job });
  });

  // agy's authorization code, or cancelling a login that waits for the user.
  app.post('/api/workspace/agent-accounts/jobs/:id/:step(code|cancel)', deps.requireWorkspaceAccess, (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job || job.action !== 'login' || !ACTIVE.includes(job.state)) return void res.status(404).json({ error: 'No login in progress' });
    if (req.params.step === 'cancel') {
      enqueue({ id: crypto.randomUUID(), jobId: job.id, action: 'cancel', cli: job.cli, name: job.name });
      if (job.state === 'queued') {
        commands = commands.filter((c) => c.jobId !== job.id || c.action === 'cancel');
        update(job, { state: 'failed', message: 'Cancelled' });
      }
      return void res.json({ job });
    }
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (job.state !== 'awaiting_code') return void res.status(409).json({ error: 'This login does not wait for a code' });
    if (!code || code.length > 2000 || /\s/.test(code)) return void res.status(400).json({ error: 'Paste the authorization code or the full callback URL' });
    enqueue({ id: crypto.randomUUID(), jobId: job.id, action: 'code', cli: job.cli, name: job.name, code });
    update(job, { state: 'running', message: 'Checking the code' });
    res.json({ job });
  });

  // The worker's long poll: answers as soon as there is a command, or empty after `wait` seconds.
  app.get('/api/v1/agent-accounts/commands', deps.requireExternalAgentAuth, (req, res) => {
    const wait = Math.min(Math.max(Number(req.query.wait) || 0, 0), 25) * 1000;
    polledAt = Date.now();
    const deliver = () => {
      polledAt = Date.now();
      const batch = commands;
      commands = [];
      for (const c of batch) {
        const job = jobs.get(c.jobId);
        if (job?.state === 'queued') update(job, { state: 'running' });
      }
      res.set('Cache-Control', 'no-store').json({ commands: batch });
    };
    if (commands.length || !wait) return deliver();
    polling++;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      polling--;
      clearTimeout(timer);
      waiters = waiters.filter((w) => w !== finish);
      if (!res.writableEnded && !res.socket?.destroyed) deliver();
    };
    const timer = setTimeout(finish, wait);
    waiters.push(finish);
    res.on('close', finish);
  });

  // The worker reports a job's progress.
  app.post('/api/v1/agent-accounts/jobs/:id', deps.requireExternalAgentAuth, (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job) return void res.sendStatus(404);
    const state = req.body?.state as AccountJobState;
    if (!['running', 'awaiting_user', 'awaiting_code', 'succeeded', 'failed'].includes(state)) return void res.sendStatus(400);
    if (!ACTIVE.includes(job.state)) return void res.sendStatus(409);
    const url = typeof req.body.url === 'string' ? req.body.url.slice(0, 2000) : '';
    const userCode = typeof req.body.userCode === 'string' && /^[A-Z0-9-]{4,16}$/.test(req.body.userCode) ? req.body.userCode : undefined;
    const message = typeof req.body.message === 'string' ? req.body.message.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 300) : undefined;
    update(job, {
      state,
      ...(url && SIGN_IN_ORIGINS.some((o) => url.startsWith(o + '/')) ? { url } : {}),
      ...(userCode ? { userCode } : {}),
      ...(message !== undefined ? { message } : {}),
    });
    if (state === 'succeeded' || state === 'failed') {
      delete job.url;
      delete job.userCode;
    }
    res.sendStatus(204);
  });
}

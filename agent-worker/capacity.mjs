import { spawn, execFile } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';

const clis = ['codex', 'agy'];
const cwd = process.env.HOME;
const percent = n => Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : null;

export function codexWindows(limits) {
  const windows = [limits?.primary, limits?.secondary];
  function read(minutes) {
    const w = windows.find(w => w?.windowDurationMins === minutes);
    return { remaining: percent(100 - (w?.usedPercent ?? NaN)), reset: w?.resetsAt * 1000 || null };
  }
  return { short: read(300), week: read(10080) };
}

async function codex() {
  const proc = spawn('codex', ['app-server'], { cwd, stdio: ['pipe', 'pipe', 'ignore'], timeout: 15000 });
  proc.stdin.on('error', () => {});
  const lines = createInterface({ input: proc.stdout });
  const send = (id, method, params) => proc.stdin.write(JSON.stringify({ id, method, params }) + '\n');
  try {
    return await new Promise((resolve, reject) => {
      proc.once('error', reject);
      proc.once('exit', () => reject(new Error('Codex probe stopped')));
      send(1, 'initialize', { clientInfo: { name: 'cadence', version: '1' } });
      lines.on('line', line => {
        let msg;
        try { msg = JSON.parse(line); } catch { return; }
        if (msg.error) return reject(new Error('Codex quota unavailable'));
        if (msg.id === 1) send(2, 'account/rateLimits/read', {});
        if (msg.id === 2) resolve(codexWindows(msg.result?.rateLimitsByLimitId?.codex ?? msg.result?.rateLimits));
      });
    });
  } finally {
    lines.close();
    proc.stdin.end();
    proc.kill();
  }
}

export function agyWindows(groups, args) {
  const model = args.match(/(?:^|\s)--model[= ]+([^ ]+)/)?.[1] ?? '';
  const group = /claude|gpt/i.test(model) ? /claude|gpt/i : /gemini/i;
  const buckets = groups?.find(g => group.test(g.name))?.buckets;
  function read(window) {
    const b = buckets?.find(b => b.window === window);
    return { remaining: percent((b?.remaining_fraction ?? NaN) * 100), reset: Date.parse(b?.reset_time) || null };
  }
  return { short: read('5h'), week: read('weekly') };
}

async function agy() {
  const { stdout } = await promisify(execFile)('agy', ['usage', '--json'], { cwd, timeout: 15000 });
  return agyWindows(JSON.parse(stdout).command.data.groups, process.env.AGY_ARGS || '');
}

// Below this remaining percentage a window counts as exhausted.
const minQuota = Number(process.env.CADENCE_MIN_QUOTA ?? 1);
const retryMs = 600000;

// When a CLI can take work again: 0 when it can now. A quota rejection pauses it; so does a fresh
// reading of an exhausted window, until that window resets (or for ten minutes when no reset is known).
export function pausedUntil(q, now = Date.now()) {
  let until = q.blockedUntil > now ? q.blockedUntil : 0;
  for (const w of [q.short, q.week]) {
    if (!Number.isFinite(w?.remaining) || w.remaining >= minQuota) continue;
    if (!w.reset) until = Math.max(until, now + retryMs);
    else if (w.reset > now) until = Math.max(until, w.reset);
  }
  return until;
}

// After a quota rejection: the reset of the tightest window when the reading explains it, else ten minutes.
export function rejectedUntil(q, now = Date.now()) {
  const tight = [q.short, q.week].filter(w => Number.isFinite(w?.remaining) && w.remaining <= 10 && w.reset > now)
    .sort((a, b) => a.remaining - b.remaining)[0];
  return Math.min(Math.max(now + retryMs, tight?.reset ?? 0), now + 7 * 86400000);
}

// Prefer the less constrained account. Concurrent jobs share its remaining capacity.
export function choose(snapshot, preferred, exclude, now = Date.now()) {
  const order = [preferred, ...clis.filter(cli => cli !== preferred)];
  let best = 'wait', score = -Infinity;
  for (const cli of order) {
    const q = snapshot[cli];
    if (cli === exclude || pausedUntil(q, now) > now) continue;
    const values = [q.short, q.week].map(w => w?.remaining).filter(Number.isFinite);
    const rank = values.length ? Math.min(...values) / (1 + q.active) : -q.active;
    if (rank > score) { best = cli; score = rank; }
  }
  return best;
}

// The earliest time one of the CLIs (other than exclude) is expected to take work again.
export function nextFree(snapshot, exclude, now = Date.now()) {
  const times = clis.filter(cli => cli !== exclude).map(cli => pausedUntil(snapshot[cli], now));
  return Math.min(...times);
}

function monitor() {
  const jobs = new Map();
  const quota = { codex: {}, agy: {} };
  const blocked = { codex: 0, agy: 0 };
  function snapshot() {
    for (const pid of jobs.keys()) {
      try { process.kill(pid, 0); } catch { jobs.delete(pid); }
    }
    const result = {}, now = Date.now();
    for (const cli of clis) {
      const active = [...jobs.values()].filter(value => value === cli).length;
      const fresh = now - quota[cli].checkedAt < 180000;
      const q = { ...(fresh ? quota[cli] : {}), active, blockedUntil: blocked[cli] };
      // Published as one pause, so Cadence holds dispatches and bot wake-ups while it lasts.
      result[cli] = { ...q, blockedUntil: pausedUntil(q, now) };
    }
    return result;
  }

  async function publish() {
    const { CADENCE_URL, CADENCE_TOKEN } = process.env;
    if (!CADENCE_TOKEN || !CADENCE_URL) return;
    try {
      const response = await fetch(CADENCE_URL + '/api/v1/agent-capacity', {
        method: 'POST', headers: { Authorization: 'Bearer ' + CADENCE_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify(snapshot()), signal: AbortSignal.timeout(5000), redirect: 'error',
      });
      if (!response.ok) console.warn('Capacity report rejected', response.status);
    } catch { console.warn('Capacity report unavailable'); }
  }

  async function refresh() {
    await Promise.all(clis.map(async cli => {
      try {
        const windows = await (cli === 'codex' ? codex() : agy());
        quota[cli] = { ...windows, checkedAt: Date.now() };
      } catch { console.warn('Quota unavailable for', cli); }
    }));
    await publish();
  }

  const ready = refresh();
  setInterval(refresh, 60000);
  createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const pid = Number(url.searchParams.get('pid'));
    const cli = url.searchParams.get('cli');
    if (req.method === 'GET' && url.pathname === '/') return res.end(JSON.stringify(snapshot()));
    if (req.method !== 'POST' || !Number.isSafeInteger(pid) || pid < 1 || !clis.includes(cli)) {
      res.writeHead(400).end(); return;
    }
    await ready;
    if (url.pathname === '/reserve') {
      const exclude = url.searchParams.get('exclude');
      const current = snapshot();
      const pick = jobs.get(pid) ?? choose(current, cli, exclude);
      if (pick !== 'wait') jobs.set(pid, pick);
      // "wait <ms epoch>": no CLI can take work before that time.
      res.end(pick === 'wait' ? 'wait ' + nextFree(current, exclude) : pick);
    } else if (url.pathname === '/release') {
      if (jobs.get(pid) === cli && url.searchParams.get('limited') === '1') {
        const fresh = Date.now() - quota[cli].checkedAt < 180000;
        blocked[cli] = rejectedUntil(fresh ? quota[cli] : {});
      }
      jobs.delete(pid);
      res.end();
    } else { res.writeHead(404).end(); return; }
    void publish();
  }).listen(7318, '127.0.0.1');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) monitor();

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

// Prefer the less constrained account. Concurrent jobs share its remaining capacity.
export function choose(snapshot, preferred, exclude, now = Date.now()) {
  const order = [preferred, ...clis.filter(cli => cli !== preferred)];
  let best = 'wait', score = -Infinity;
  for (const cli of order) {
    const q = snapshot[cli];
    if (cli === exclude || q.blockedUntil > now) continue;
    const values = [q.short, q.week].map(w => w?.remaining).filter(Number.isFinite);
    if (values.includes(0)) continue;
    const rank = values.length ? Math.min(...values) / (1 + q.active) : -q.active;
    if (rank > score) { best = cli; score = rank; }
  }
  return best;
}

function monitor() {
  const jobs = new Map();
  const quota = { codex: {}, agy: {} };
  const blocked = { codex: 0, agy: 0 };
  function snapshot() {
    for (const pid of jobs.keys()) {
      try { process.kill(pid, 0); } catch { jobs.delete(pid); }
    }
    const result = {};
    for (const cli of clis) {
      const active = [...jobs.values()].filter(value => value === cli).length;
      const fresh = Date.now() - quota[cli].checkedAt < 180000;
      result[cli] = { ...(fresh ? quota[cli] : {}), active, blockedUntil: blocked[cli] };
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
      const pick = jobs.get(pid) ?? choose(snapshot(), cli, url.searchParams.get('exclude'));
      if (pick !== 'wait') jobs.set(pid, pick);
      res.end(pick);
    } else if (url.pathname === '/release') {
      if (jobs.get(pid) === cli && url.searchParams.get('limited') === '1') blocked[cli] = Date.now() + 600000;
      jobs.delete(pid);
      res.end();
    } else { res.writeHead(404).end(); return; }
    void publish();
  }).listen(7318, '127.0.0.1');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) monitor();

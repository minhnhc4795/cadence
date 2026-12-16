import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, LogIn, LogOut, Pencil, Plus, Power, Trash2, X } from 'lucide-react';
import { workspaceApi } from '../lib/api.ts';
import type { AccountCapacity, AccountJob, AccountSettings, AgentAccountsState, AgentCliKind } from '../shared/types.ts';
import { AGENT_CLI_COLORS, AGENT_CLI_LABELS, AGENT_CLIS } from '../shared/usage.ts';
import { ACCOUNT_NAME_PATTERN, ACCOUNT_ROLES } from '../shared/workflow.ts';

type Cli = AgentCliKind;
const CLIS = AGENT_CLIS;
const ACTIVE: AccountJob['state'][] = ['queued', 'running', 'awaiting_user', 'awaiting_code'];
const isActive = (job: AccountJob) => ACTIVE.includes(job.state);

const inputClass =
  'h-9 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';
const primaryButton =
  'inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50';
const ghostButton =
  'inline-flex h-7 items-center gap-1 rounded px-2 text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800';
const dangerButton =
  'inline-flex h-7 items-center gap-1 rounded px-2 text-xs text-red-600 hover:bg-red-50 disabled:opacity-40 dark:text-red-400 dark:hover:bg-red-950/50';

/** A time that says the day too when it is not today: a pause until tomorrow must not read as soon. */
export function formatWhen(ms: number, now = Date.now()): string {
  const date = new Date(ms);
  const sameDay = new Date(now).toDateString() === date.toDateString();
  return sameDay
    ? date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function accountStatus(a: AccountCapacity, now: number): { label: string; tone: string } {
  if (!a.enabled) return { label: 'Disabled', tone: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' };
  if (a.loggedIn === false) return { label: 'Signed out', tone: 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300' };
  if (a.blockedUntil > now) {
    return { label: 'Paused until ' + formatWhen(a.blockedUntil, now), tone: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300' };
  }
  return { label: 'Ready', tone: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' };
}

function QuotaCell({ a, window, now }: { a: AccountCapacity; window: 'short' | 'week'; now: number }) {
  const fresh = now - a.checkedAt < 180000;
  const value = fresh ? a[window].remaining : null;
  const reset = fresh ? a[window].reset : null;
  return (
    <div className="min-w-[110px]">
      <div className="flex items-baseline justify-between gap-2">
        <strong className="tabular-nums text-slate-900 dark:text-slate-100">{value === null ? '—' : Math.round(value) + '%'}</strong>
        {reset && <span className="text-[11px] text-slate-500 dark:text-slate-400">resets {formatWhen(reset, now)}</span>}
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        {value !== null && (
          <div className="h-full rounded-full" style={{ width: value + '%', background: value <= 10 ? '#dc3c3d' : AGENT_CLI_COLORS[a.cli].light }} />
        )}
      </div>
    </div>
  );
}

function SettingsEditor({
  account,
  projectKeys,
  onSave,
  onClose,
}: {
  account: AccountCapacity;
  projectKeys: string[];
  onSave: (settings: AccountSettings) => Promise<void>;
  onClose: () => void;
}) {
  const [priority, setPriority] = useState(String(account.priority));
  const [maxJobs, setMaxJobs] = useState(String(account.maxJobs));
  const [roles, setRoles] = useState<string[]>(account.roles);
  const [projects, setProjects] = useState<string[]>(account.projects);
  const [saving, setSaving] = useState(false);
  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  const valid = /^-?\d{1,4}$/.test(priority) && /^\d{1,3}$/.test(maxJobs);
  const keys = [...new Set([...projectKeys.map((k) => k.toLowerCase()), ...projects])];

  return (
    <form
      className="space-y-3 rounded-md border border-slate-200 bg-slate-50 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/40"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid) return;
        setSaving(true);
        try {
          await onSave({ enabled: account.enabled, priority: Number(priority), maxJobs: Number(maxJobs), roles, projects });
          onClose();
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="flex flex-wrap gap-4">
        <label className="space-y-1">
          <span className="block font-medium text-slate-700 dark:text-slate-300">Priority</span>
          <input className={inputClass + ' w-24'} value={priority} onChange={(e) => setPriority(e.target.value)} inputMode="numeric" />
          <span className="block text-[11px] text-slate-500">Higher is used first, whatever its quota.</span>
        </label>
        <label className="space-y-1">
          <span className="block font-medium text-slate-700 dark:text-slate-300">Max concurrent runs</span>
          <input className={inputClass + ' w-24'} value={maxJobs} onChange={(e) => setMaxJobs(e.target.value)} inputMode="numeric" />
          <span className="block text-[11px] text-slate-500">0 means no limit.</span>
        </label>
      </div>
      <fieldset>
        <legend className="mb-1 font-medium text-slate-700 dark:text-slate-300">Runs it takes (none ticked: all)</legend>
        <div className="flex flex-wrap gap-3">
          {ACCOUNT_ROLES.map((role) => (
            <label key={role.id} className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input type="checkbox" checked={roles.includes(role.id)} onChange={() => setRoles(toggle(roles, role.id))} />
              {role.label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1 font-medium text-slate-700 dark:text-slate-300">Projects (none ticked: all)</legend>
        <div className="flex flex-wrap gap-3">
          {keys.map((key) => (
            <label key={key} className="inline-flex items-center gap-1.5 font-mono uppercase text-slate-700 dark:text-slate-300">
              <input type="checkbox" checked={projects.includes(key)} onChange={() => setProjects(toggle(projects, key))} />
              {key}
            </label>
          ))}
          {keys.length === 0 && <span className="text-slate-500">No projects yet.</span>}
        </div>
      </fieldset>
      <div className="flex gap-2">
        <button type="submit" className={primaryButton} disabled={!valid || saving}>
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          Save
        </button>
        <button type="button" className={ghostButton} onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function LoginCard({ job, onChanged }: { job: AccountJob; onChanged: () => void }) {
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = `${AGENT_CLI_LABELS[job.cli]} · ${job.name}`;

  return (
    <div
      role="status"
      aria-label={`Sign-in for ${job.cli}/${job.name}`}
      className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/60 p-4 text-sm dark:border-blue-900 dark:bg-blue-950/30"
    >
      <div className="flex items-center justify-between gap-2">
        <strong className="text-slate-900 dark:text-slate-100">Signing in {label}</strong>
        <button
          type="button"
          className={ghostButton}
          onClick={async () => {
            await workspaceApi.cancelAccountJob(job.id).catch(() => {});
            onChanged();
          }}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          Cancel
        </button>
      </div>
      {(job.state === 'queued' || (job.state === 'running' && !job.url)) && (
        <p className="text-xs text-slate-600 dark:text-slate-300">{job.message || 'Waiting for the worker to start the sign-in…'}</p>
      )}
      {job.url && (
        <ol className="list-decimal space-y-2 pl-5 text-xs text-slate-700 dark:text-slate-300">
          <li>
            <a href={job.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-blue-700 underline dark:text-blue-300">
              Open the sign-in page
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>{' '}
            and sign in to the account this worker should use.
          </li>
          {job.userCode && (
            <li>
              Enter this one-time code:{' '}
              <code className="rounded bg-white px-2 py-1 font-mono text-base font-semibold tracking-wider text-slate-900 dark:bg-slate-900 dark:text-slate-100">
                {job.userCode}
              </code>{' '}
              <button
                type="button"
                className={ghostButton}
                onClick={() => {
                  void navigator.clipboard?.writeText(job.userCode ?? '');
                  setCopied(true);
                }}
              >
                {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </li>
          )}
          {job.state === 'awaiting_code' && (
            <li>
              <form
                className="mt-1 flex flex-wrap gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setError(null);
                  try {
                    await workspaceApi.sendAccountCode(job.id, code.trim());
                    setCode('');
                    onChanged();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : String(err));
                  }
                }}
              >
                <input
                  className={inputClass + ' min-w-[260px] flex-1 font-mono'}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Authorization code or full callback URL"
                  aria-label="Authorization code"
                  autoComplete="off"
                />
                <button type="submit" className={primaryButton} disabled={!code.trim()}>
                  Submit code
                </button>
              </form>
            </li>
          )}
        </ol>
      )}
      {job.url && job.state === 'running' && <p className="text-xs text-slate-600 dark:text-slate-300">{job.message || 'Checking…'}</p>}
      {job.state === 'awaiting_user' && <p className="text-xs text-slate-500 dark:text-slate-400">This page updates by itself once the sign-in is done.</p>}
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}

export function AgentAccountsView({ projectKeys }: { projectKeys: string[] }) {
  const [data, setData] = useState<AgentAccountsState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [newCli, setNewCli] = useState<Cli>('codex');
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await workspaceApi.getAgentAccounts());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const busy = data?.jobs.some(isActive) ?? false;
  useEffect(() => {
    void load();
    const timer = setInterval(load, busy ? 2000 : 15000);
    return () => clearInterval(timer);
  }, [load, busy]);

  const start = async (action: AccountJob['action'], cli: Cli, name: string, settings?: AccountSettings) => {
    setActionError(null);
    try {
      await workspaceApi.startAccountJob({ action, cli, name, ...(settings ? { settings } : {}) });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
      throw err;
    } finally {
      void load();
    }
  };

  const now = data?.now ?? Date.now();
  const activeJobs = data?.jobs.filter(isActive) ?? [];
  const logins = activeJobs.filter((j) => j.action === 'login');
  const finished = (data?.jobs ?? []).filter((j) => !isActive(j)).slice(0, 5);
  const jobFor = (a: AccountCapacity) => activeJobs.find((j) => j.cli === a.cli && j.name === a.name);
  // The CLIs installed on the worker: each reports at least its default account.
  const workerClis = CLIS.filter((cli) => data?.accounts.some((a) => a.cli === cli));
  const nameTaken = data?.accounts.some((a) => a.cli === newCli && a.name === newName);
  const nameValid = ACCOUNT_NAME_PATTERN.test(newName);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Agent Accounts</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
            The agent CLI logins the worker balances runs across. Credentials stay on the worker; Cadence only sees each account's
            settings, login state and quota.
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
            data?.workerConnected
              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${data?.workerConnected ? 'bg-emerald-500' : 'bg-slate-400'}`} aria-hidden="true" />
          {data?.workerConnected ? 'Worker connected' : 'Worker not connected'}
          {data && data.reportedAt > 0 && <span className="font-normal opacity-80">· reported {formatWhen(data.reportedAt, now)}</span>}
        </span>
      </div>

      {loadError && <p className="text-sm text-red-600 dark:text-red-400">{loadError}</p>}
      {data && !data.workerConnected && (
        <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          The worker is not listening for account changes, so changes here are disabled. It connects when it runs with CADENCE_BALANCE=true
          and a CADENCE_TOKEN for this dashboard. On the worker, <code className="font-mono">cadence-auth</code> still works.
        </p>
      )}

      <section aria-label="Add account" className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="font-semibold text-slate-900 dark:text-slate-100">Add an account</h2>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
          Use several accounts only where the provider's terms allow it, such as separate team seats.
        </p>
        <form
          className="mt-3 flex flex-wrap items-center gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!nameValid || nameTaken) return;
            await start('login', newCli, newName).then(() => setNewName('')).catch(() => {});
          }}
        >
          <select aria-label="CLI" className={inputClass} value={newCli} onChange={(e) => setNewCli(e.target.value as Cli)}>
            {(workerClis.length ? workerClis : CLIS).map((cli) => (
              <option key={cli} value={cli}>
                {AGENT_CLI_LABELS[cli]}
              </option>
            ))}
          </select>
          <input
            aria-label="Account name"
            className={inputClass + ' min-w-[200px]'}
            value={newName}
            onChange={(e) => setNewName(e.target.value.toLowerCase())}
            placeholder="Account name, e.g. team-02"
          />
          <button type="submit" className={primaryButton} disabled={!data?.workerConnected || !nameValid || nameTaken}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add and sign in
          </button>
          {newName && !nameValid && <span className="text-xs text-red-600 dark:text-red-400">a-z, 0-9, - and _, up to 32 characters</span>}
          {nameTaken && <span className="text-xs text-red-600 dark:text-red-400">{newCli}/{newName} already exists</span>}
        </form>
      </section>

      {logins.map((job) => (
        <LoginCard key={job.id} job={job} onChanged={load} />
      ))}
      {actionError && <p className="text-sm text-red-600 dark:text-red-400">{actionError}</p>}

      {(data && workerClis.length ? workerClis : CLIS).map((cli) => {
        const accounts = data?.accounts.filter((a) => a.cli === cli) ?? [];
        return (
          <section key={cli} aria-label={`${AGENT_CLI_LABELS[cli]} accounts`} className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <h2 className="border-b border-slate-200 px-5 py-3 font-semibold text-slate-900 dark:border-slate-800 dark:text-slate-100">
              {AGENT_CLI_LABELS[cli]}
            </h2>
            {accounts.length === 0 ? (
              <p className="px-5 py-4 text-xs text-slate-500">{data ? 'The worker reported no accounts.' : 'Loading…'}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-slate-500 dark:text-slate-400">
                    <tr>
                      {['Account', 'Status', '5 hours', 'Weekly', 'Running', 'Priority', 'Takes', ''].map((h) => (
                        <th key={h} className="px-5 py-2 font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {accounts.map((a) => {
                      const key = a.cli + '/' + a.name;
                      const status = accountStatus(a, now);
                      const job = jobFor(a);
                      const locked = !data?.workerConnected || Boolean(job);
                      const scope = [
                        a.roles.length ? a.roles.map((r) => ACCOUNT_ROLES.find((x) => x.id === r)?.label ?? r).join(', ') : 'All runs',
                        a.projects.length ? a.projects.map((p) => p.toUpperCase()).join(', ') : 'all projects',
                      ].join(' · ');
                      return [
                        <tr key={key} className="border-t border-slate-100 align-top dark:border-slate-800">
                          <td className="px-5 py-3">
                            <div className="font-mono font-medium text-slate-900 dark:text-slate-100">{a.name}</div>
                            {a.name === 'default' && <div className="text-[11px] text-slate-500">The CLI's own login</div>}
                          </td>
                          <td className="px-5 py-3">
                            <span className={`inline-block whitespace-nowrap rounded px-2 py-0.5 font-medium ${status.tone}`}>{status.label}</span>
                            {job && <div className="mt-1 text-[11px] text-slate-500">{job.action === 'login' ? 'Signing in…' : 'Updating…'}</div>}
                          </td>
                          <td className="px-5 py-3">
                            <QuotaCell a={a} window="short" now={now} />
                          </td>
                          <td className="px-5 py-3">
                            <QuotaCell a={a} window="week" now={now} />
                          </td>
                          <td className="px-5 py-3 tabular-nums text-slate-700 dark:text-slate-300">
                            {a.active}
                            {a.maxJobs > 0 && <span className="text-slate-500"> / {a.maxJobs}</span>}
                          </td>
                          <td className="px-5 py-3 tabular-nums text-slate-700 dark:text-slate-300">{a.priority}</td>
                          <td className="max-w-[220px] px-5 py-3 text-slate-600 dark:text-slate-300">{scope}</td>
                          <td className="px-5 py-3">
                            <div className="flex flex-wrap justify-end gap-1">
                              <button
                                type="button"
                                className={ghostButton}
                                disabled={locked}
                                onClick={() => void start('set', a.cli, a.name, { ...a, enabled: !a.enabled }).catch(() => {})}
                              >
                                <Power className="h-3.5 w-3.5" aria-hidden="true" />
                                {a.enabled ? 'Disable' : 'Enable'}
                              </button>
                              <button type="button" className={ghostButton} disabled={locked} onClick={() => setEditing(editing === key ? null : key)}>
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                Edit
                              </button>
                              {a.loggedIn !== true ? (
                                <button type="button" className={ghostButton} disabled={locked} onClick={() => void start('login', a.cli, a.name).catch(() => {})}>
                                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                                  Sign in
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className={ghostButton}
                                  disabled={locked}
                                  onClick={() => {
                                    if (window.confirm(`Sign ${key} out? Runs stop using it until it signs in again.`)) void start('logout', a.cli, a.name).catch(() => {});
                                  }}
                                >
                                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                                  Sign out
                                </button>
                              )}
                              {a.name !== 'default' && (
                                <button
                                  type="button"
                                  className={dangerButton}
                                  disabled={locked}
                                  onClick={() => {
                                    if (window.confirm(`Remove ${key}? Its login, sessions and settings are deleted from the worker.`)) void start('remove', a.cli, a.name).catch(() => {});
                                  }}
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  Remove
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>,
                        editing === key && (
                          <tr key={key + ':edit'}>
                            <td colSpan={8} className="px-5 pb-4">
                              <SettingsEditor
                                account={a}
                                projectKeys={projectKeys}
                                onSave={(settings) => start('set', a.cli, a.name, settings)}
                                onClose={() => setEditing(null)}
                              />
                            </td>
                          </tr>
                        ),
                      ];
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}

      {finished.length > 0 && (
        <section aria-label="Recent account changes" className="space-y-1 text-xs">
          <h2 className="font-semibold text-slate-900 dark:text-slate-100">Recent changes</h2>
          {finished.map((job) => (
            <p key={job.id} className={job.state === 'succeeded' ? 'text-slate-600 dark:text-slate-300' : 'text-red-600 dark:text-red-400'}>
              {formatWhen(job.updatedAt, now)} · {job.action} {job.cli}/{job.name}: {job.message || job.state}
            </p>
          ))}
        </section>
      )}
    </div>
  );
}

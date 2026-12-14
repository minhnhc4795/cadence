import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Lightbulb, Plus } from 'lucide-react';
import type { EpicState, Task, TaskPriority } from '../shared/types.ts';
import { EPIC_STATES, epicProgress, type EpicProgress } from '../shared/workflow.ts';
import { LabelChips } from './LabelPicker.tsx';

interface EpicsViewProps {
  /** The project's tasks: its epics and the tickets under them. */
  tasks: Task[];
  onSelectTask: (taskId: string) => void;
  onLogIdea: (payload: { title: string; description: string; priority: TaskPriority }) => Promise<void>;
  onOpenCreateEpic: () => void;
}

const BOARD_STATES: EpicState[] = ['idea', 'proposed', 'active', 'done'];

const PRIORITY_DOT: Record<TaskPriority, string> = {
  urgent: 'bg-red-500',
  high: 'bg-orange-500',
  medium: 'bg-blue-500',
  low: 'bg-slate-400',
};

const EMPTY_TEXT: Record<EpicState, string> = {
  idea: 'No ideas waiting. Write one above: the PO shapes it on its next run.',
  proposed: 'Nothing to approve. The PO proposes epics from your ideas and from research into similar products.',
  active: 'No active epics. Approve a proposed epic to hand it to the BA.',
  done: 'Nothing closed yet.',
  rejected: 'Nothing rejected.',
};

function ageOf(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

/** First non-empty line of a Markdown description, without heading or list markers. */
function snippet(description: string): string {
  const line = description
    .split('\n')
    .map((l) => l.replace(/^[#>*\-\s]+/, '').trim())
    .find(Boolean);
  return line ?? '';
}

export function EpicsView({ tasks, onSelectTask, onLogIdea, onOpenCreateEpic }: EpicsViewProps) {
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [showDetails, setShowDetails] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showRejected, setShowRejected] = useState(false);

  const epics = useMemo(
    () =>
      tasks
        .filter((t) => t.type === 'epic')
        .map((epic) => ({ epic, progress: epicProgress(epic.id, tasks) }))
        // Oldest first, like the PO and BA work them.
        .sort((a, b) => a.epic.createdAt.localeCompare(b.epic.createdAt)),
    [tasks]
  );
  const byState = (state: EpicState) => epics.filter((e) => e.epic.epicState === state);
  const unlinked = useMemo(
    () => tasks.filter((t) => t.type !== 'epic' && !t.parentId && t.status !== 'done').length,
    [tasks]
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await onLogIdea({ title: title.trim(), description: details.trim(), priority });
      setTitle('');
      setDetails('');
      setPriority('medium');
      setShowDetails(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not log the idea.');
    } finally {
      setSubmitting(false);
    }
  }

  const rejected = byState('rejected');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Epics &amp; Ideas</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500 dark:text-slate-400">
            Write a direction in plain words. The PO turns an idea into an epic with scope and success criteria,
            the BA splits an active epic into 1–3 AU stories, and its progress follows those stories.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenCreateEpic}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          New Epic
        </button>
      </div>

      {/* Quick add: an idea is a title and, optionally, a few lines */}
      <form
        onSubmit={handleSubmit}
        className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
      >
        <label htmlFor="idea-title" className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400">
          <Lightbulb className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
          Log an idea for the PO
        </label>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <input
            id="idea-title"
            type="text"
            value={title}
            maxLength={180}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Support a second TTS engine, or redesign the review tab"
            className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as TaskPriority)}
            aria-label="Idea priority"
            className="rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </select>
          <button
            type="submit"
            disabled={submitting || !title.trim()}
            className="rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Logging...' : 'Log Idea'}
          </button>
        </div>
        {showDetails ? (
          <textarea
            rows={4}
            value={details}
            maxLength={8000}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Why it matters, what good looks like, links, constraints. Rough notes are fine."
            className="mt-2 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          />
        ) : (
          <button
            type="button"
            onClick={() => setShowDetails(true)}
            className="mt-2 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
          >
            Add details
          </button>
        )}
        {error && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
      </form>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {BOARD_STATES.map((state) => {
          const def = EPIC_STATES.find((s) => s.id === state)!;
          const items = byState(state);
          return (
            <section
              key={state}
              aria-label={`${def.label} epics`}
              className="flex flex-col rounded-lg border border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-900/40"
            >
              <header className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{def.label}</h2>
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">{items.length}</span>
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">Next: {def.handledBy}</p>
              </header>
              <div className="flex-1 space-y-2 p-3">
                {items.length === 0 ? (
                  <p className="px-1 py-6 text-center text-xs text-slate-500 dark:text-slate-400">{EMPTY_TEXT[state]}</p>
                ) : (
                  items.map(({ epic, progress }) => (
                    <EpicCard key={epic.id} epic={epic} progress={progress} onOpen={() => onSelectTask(epic.id)} />
                  ))
                )}
              </div>
            </section>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
        <button
          type="button"
          onClick={() => setShowRejected((v) => !v)}
          className="inline-flex items-center gap-1 font-medium hover:text-slate-800 dark:hover:text-slate-200"
          aria-expanded={showRejected}
        >
          {showRejected ? <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
          Rejected ({rejected.length})
        </button>
        {unlinked > 0 && (
          <span>
            {unlinked} open ticket{unlinked === 1 ? ' has' : 's have'} no epic.
          </span>
        )}
      </div>
      {showRejected && (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
          {rejected.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">{EMPTY_TEXT.rejected}</p>
          ) : (
            rejected.map(({ epic, progress }) => (
              <EpicCard key={epic.id} epic={epic} progress={progress} onOpen={() => onSelectTask(epic.id)} />
            ))
          )}
        </div>
      )}
    </div>
  );
}

function EpicCard({ epic, progress, onOpen }: { epic: Task; progress: EpicProgress; onOpen: () => void }) {
  const state = epic.epicState ?? 'idea';
  const text = snippet(epic.description);

  let hint: { text: string; tone: 'muted' | 'warn' | 'good' } | null = null;
  if (state === 'idea') hint = { text: `Waiting for the PO · logged ${ageOf(epic.createdAt)}`, tone: 'muted' };
  else if (state === 'proposed') hint = { text: 'Waiting for your approval: open it to approve or reject', tone: 'warn' };
  else if (state === 'active' && progress.total === 0) hint = { text: 'Waiting for the BA to split it into stories', tone: 'warn' };
  else if (state === 'active' && progress.allDelivered) hint = { text: 'Every story delivered: ready to close', tone: 'good' };
  else if (state === 'active' && progress.inBacklog > 0)
    hint = { text: `${progress.inBacklog} stor${progress.inBacklog === 1 ? 'y' : 'ies'} not refined yet`, tone: 'muted' };

  return (
    <button
      type="button"
      onClick={onOpen}
      className="block w-full rounded-md border border-slate-200 bg-white p-3 text-left transition-colors hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-700"
    >
      <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <span className={`h-2 w-2 shrink-0 rounded-full ${PRIORITY_DOT[epic.priority]}`} title={`${epic.priority} priority`} />
        <span className="font-mono font-medium">{epic.key}</span>
        <LabelChips labels={epic.labels} className="ml-auto flex-nowrap" />
      </div>
      <div className="mt-1.5 text-sm font-medium leading-snug text-slate-900 dark:text-slate-100">{epic.title}</div>
      {text && <p className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">{text}</p>}

      {progress.total > 0 && (
        <div className="mt-3">
          <div
            className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress.percent}
            aria-label={`${epic.key} progress`}
          >
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${progress.percent}%` }} />
          </div>
          <div className="mt-1 flex justify-between font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            <span>
              {progress.delivered}/{progress.total} tickets
            </span>
            <span>
              {progress.deliveredPoints}/{progress.points} pts · {progress.percent}%
            </span>
          </div>
        </div>
      )}

      {hint && (
        <p
          className={`mt-2 text-[11px] ${
            hint.tone === 'warn'
              ? 'text-amber-700 dark:text-amber-400'
              : hint.tone === 'good'
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          {hint.text}
        </p>
      )}
    </button>
  );
}

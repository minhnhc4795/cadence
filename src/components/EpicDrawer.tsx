import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { EpicState, Task, TaskPriority } from '../shared/types.ts';
import { EPIC_STATES, STATUS_LABELS, epicProgress, isDelivered } from '../shared/workflow.ts';
import { LabelPicker } from './LabelPicker.tsx';

interface EpicDrawerProps {
  epic: Task;
  /** The project's tasks, for the epic's tickets. */
  tasks: Task[];
  onOpenTask: (taskId: string) => void;
  onAddStory: (epicId: string) => void;
  onClose: () => void;
  onSave: (
    epicId: string,
    patch: Partial<{ title: string; description: string; priority: TaskPriority; epicState: EpicState; labels: string[] }>
  ) => Promise<void>;
  onDelete: (epicId: string) => Promise<void>;
}

export function EpicDrawer({ epic, tasks, onOpenTask, onAddStory, onClose, onSave, onDelete }: EpicDrawerProps) {
  const [title, setTitle] = useState(epic.title);
  const [description, setDescription] = useState(epic.description);
  const [priority, setPriority] = useState<TaskPriority>(epic.priority);
  const [epicState, setEpicState] = useState<EpicState>(epic.epicState ?? 'idea');
  const [labels, setLabels] = useState<string[]>(epic.labels);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setTitle(epic.title);
    setDescription(epic.description);
    setPriority(epic.priority);
    setEpicState(epic.epicState ?? 'idea');
    setLabels(epic.labels);
    setConfirmDelete(false);
    setError(null);
  }, [epic]);

  const children = useMemo(
    () => tasks.filter((t) => t.parentId === epic.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [tasks, epic.id]
  );
  const progress = useMemo(() => epicProgress(epic.id, tasks), [tasks, epic.id]);
  const stateDef = EPIC_STATES.find((s) => s.id === epicState)!;

  /** Approve or reject a proposal, keeping any edits made in the form. */
  async function decide(next: EpicState) {
    if (!title.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(epic.id, { title: title.trim(), description: description.trim(), priority, epicState: next, labels });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the epic.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(epic.id, { title: title.trim(), description: description.trim(), priority, epicState, labels });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the epic.');
    } finally {
      setSaving(false);
    }
  }

  const inputClass =
    'mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[1px]" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Epic ${epic.key}`}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-xl flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{epic.key}</span>
            <span aria-hidden="true">·</span>
            <span>Epic</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Logged {new Date(epic.createdAt).toLocaleDateString()}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close epic drawer"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <div>
            <label htmlFor="epic-title" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Title
            </label>
            <input
              id="epic-title"
              type="text"
              required
              maxLength={180}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={`${inputClass} font-medium`}
            />
          </div>

          <div>
            <label htmlFor="epic-description" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Vision, scope &amp; success criteria
            </label>
            <textarea
              id="epic-description"
              rows={10}
              maxLength={8000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="An idea can be one line. The PO fills in: problem, vision, in scope, out of scope, success criteria, open questions."
              className={`${inputClass} text-slate-800 dark:text-slate-200`}
            />
            <p className="mt-1 text-right font-mono text-[11px] tabular-nums text-slate-400">{description.length}/8000</p>
          </div>

          {epic.epicState === 'proposed' && (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 dark:border-amber-900/60 dark:bg-amber-950/30">
              <p className="text-xs font-medium text-amber-900 dark:text-amber-200">The PO proposes this epic.</p>
              <p className="mt-0.5 text-[11px] leading-snug text-amber-800 dark:text-amber-300">
                Read the vision, scope and success criteria above. Approving makes it active and hands it to the BA. To reject it, add the
                reason to the description first.
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void decide('active')}
                  className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  Approve
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void decide('rejected')}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Reject
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="epic-state" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                State
              </label>
              <select
                id="epic-state"
                value={epicState}
                onChange={(e) => setEpicState(e.target.value as EpicState)}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {EPIC_STATES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] leading-snug text-slate-500 dark:text-slate-400">Next: {stateDef.handledBy}</p>
            </div>
            <div>
              <label htmlFor="epic-priority" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Priority
              </label>
              <select
                id="epic-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
          </div>
          <p className="-mt-2 text-[11px] leading-snug text-slate-500 dark:text-slate-400">{stateDef.description}</p>

          <div>
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">Labels</span>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Optional. Lane and origin rules apply to the stories, not the epic.
            </p>
            <div className="mt-1.5">
              <LabelPicker value={labels} onChange={setLabels} />
            </div>
          </div>

          {/* Progress and tickets */}
          <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Tickets{' '}
                <span className="font-mono font-normal tabular-nums text-slate-500 dark:text-slate-400">
                  {progress.delivered}/{progress.total} delivered · {progress.deliveredPoints}/{progress.points} pts
                </span>
              </h3>
              <button
                type="button"
                onClick={() => onAddStory(epic.id)}
                disabled={epic.epicState === 'rejected'}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50 disabled:opacity-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add story
              </button>
            </div>
            {progress.total > 0 && (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div className="h-full rounded-full bg-emerald-500" style={{ width: `${progress.percent}%` }} />
              </div>
            )}
            {children.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                {epicState === 'idea' || epicState === 'proposed'
                  ? 'No stories yet. Once it is approved (active), the BA splits it into 1–3 AU stories.'
                  : 'No stories yet. The BA creates them with this epic set, or add one here.'}
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100 rounded-md border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {children.map((child) => (
                  <li key={child.id}>
                    <button
                      type="button"
                      onClick={() => onOpenTask(child.id)}
                      className="flex w-full items-center gap-3 px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <span className="w-16 shrink-0 font-mono font-medium text-slate-500 dark:text-slate-400">{child.key}</span>
                      <span
                        className={`min-w-0 flex-1 truncate ${
                          isDelivered(child.status)
                            ? 'text-slate-500 line-through dark:text-slate-500'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {child.title}
                      </span>
                      <span className="shrink-0 text-slate-500 dark:text-slate-400">{STATUS_LABELS[child.status]}</span>
                      <span className="w-10 shrink-0 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {child.storyPoints} pts
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {epicState === 'active' && progress.allDelivered && (
              <p className="mt-2 text-[11px] text-emerald-700 dark:text-emerald-400">
                Every ticket is delivered. Check the success criteria and set the state to Done.
              </p>
            )}
          </div>

          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

          <div className="flex items-center justify-between border-t border-slate-200 pt-4 dark:border-slate-800">
            <div>
              {confirmDelete ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-red-600 dark:text-red-400">
                    Delete {epic.key}?{children.length > 0 ? ` Its ${children.length} tickets stay, without an epic.` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await onDelete(epic.id);
                      onClose();
                    }}
                    className="rounded bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-700"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="rounded px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Delete
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-md px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

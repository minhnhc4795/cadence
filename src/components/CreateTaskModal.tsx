import { useState } from 'react';
import { X } from 'lucide-react';
import type {
  EpicState,
  PipelineState,
  Sprint,
  Task,
  TaskPriority,
  TaskStatus,
  TaskType,
  TeamMember,
} from '../shared/types.ts';
import { EPIC_STATES, EPIC_STATE_LABELS, TASK_STATUSES } from '../shared/workflow.ts';
import { LabelPicker } from './LabelPicker.tsx';

interface CreateTaskModalProps {
  open: boolean;
  defaultSprintId: string | null;
  defaultStatus: TaskStatus;
  /** Pre-selects the epic the new ticket belongs to. */
  defaultParentId?: string | null;
  defaultType?: TaskType;
  sprints: Sprint[];
  members: TeamMember[];
  /** The project's epics, for the epic picker. */
  epics?: Task[];
  onClose: () => void;
  onCreate: (payload: {
    title: string;
    description: string;
    status: TaskStatus;
    priority: TaskPriority;
    type: TaskType;
    storyPoints: number;
    sprintId: string | null;
    assigneeId: string | null;
    labels: string[];
    repoBranch: string;
    pipelineState: PipelineState;
    parentId: string | null;
    epicState?: EpicState;
  }) => Promise<void>;
}

export function CreateTaskModal({
  open,
  defaultSprintId,
  defaultStatus,
  defaultParentId = null,
  defaultType = 'story',
  sprints,
  members,
  epics = [],
  onClose,
  onCreate,
}: CreateTaskModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<TaskStatus>(defaultStatus);
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [type, setType] = useState<TaskType>(defaultType);
  const [parentId, setParentId] = useState<string>(defaultParentId ?? '');
  const [epicState, setEpicState] = useState<EpicState>('active');
  const [storyPoints, setStoryPoints] = useState(3);
  const [sprintId, setSprintId] = useState<string>(defaultSprintId ?? '');
  const [assigneeId, setAssigneeId] = useState<string>('agent-agy');
  const [repoBranch, setRepoBranch] = useState('');
  const [labels, setLabels] = useState<string[]>([]);
  const [queueImmediately, setQueueImmediately] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const selectedMember = members.find((m) => m.id === assigneeId);
  const isEpicType = type === 'epic';
  const pickableEpics = epics.filter((e) => e.epicState !== 'rejected' || e.id === parentId);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    try {
      await onCreate(
        isEpicType
          ? {
              // An epic is never in a sprint, assigned to a runner or queued.
              title: title.trim(),
              description: description.trim(),
              status: 'backlog',
              priority,
              type,
              storyPoints: 0,
              sprintId: null,
              assigneeId: null,
              labels,
              repoBranch: '',
              pipelineState: 'idle',
              parentId: null,
              epicState,
            }
          : {
              title: title.trim(),
              description: description.trim(),
              status,
              priority,
              type,
              storyPoints,
              sprintId: sprintId || null,
              assigneeId: assigneeId || null,
              labels,
              repoBranch: repoBranch.trim(),
              pipelineState: queueImmediately && selectedMember?.kind === 'agent' ? 'queued' : 'idle',
              parentId: parentId || null,
            }
      );
      setTitle('');
      setDescription('');
      setRepoBranch('');
      setLabels([]);
      setQueueImmediately(false);
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEpicType ? 'Create Epic' : 'Create New Issue'}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {isEpicType ? 'Create Epic' : 'Create Issue'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Issue Title
            </label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Add Redis idempotency check to webhook ingestion"
              className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              {isEpicType ? 'Vision, scope & success criteria' : 'Description / Agent Prompt Context'}
            </label>
            <textarea
              rows={isEpicType ? 6 : 3}
              maxLength={isEpicType ? 8000 : 2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                isEpicType
                  ? 'Problem, vision, in scope, out of scope, success criteria, open questions...'
                  : 'Specify files, tests, and expected behavior for human engineers or CLI agents...'
              }
              className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Type
              </label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as TaskType)}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="story">Story</option>
                <option value="task">Task</option>
                <option value="bug">Bug</option>
                <option value="chore">Chore</option>
                <option value="epic">Epic</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Priority
              </label>
              <select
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

            {isEpicType ? (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  State
                </label>
                <select
                  value={epicState}
                  onChange={(e) => setEpicState(e.target.value as EpicState)}
                  className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {EPIC_STATES.filter((s) => s.id === 'idea' || s.id === 'active').map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Story Points
              </label>
              <select
                value={storyPoints}
                onChange={(e) => setStoryPoints(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {[1, 2, 3, 5, 8, 13].map((pts) => (
                  <option key={pts} value={pts}>
                    {pts} pts
                  </option>
                ))}
              </select>
            </div>
            )}
          </div>

          {isEpicType && (
            <p className="-mt-1 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
              {EPIC_STATES.find((s) => s.id === epicState)?.description} An epic is never in a sprint or dispatched; its
              stories are.
            </p>
          )}

          {!isEpicType && (
          <>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Epic
            </label>
            <select
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="">No epic</option>
              {pickableEpics.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.key} · {e.title} ({EPIC_STATE_LABELS[e.epicState ?? 'idea']})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Sprint / Backlog
              </label>
              <select
                value={sprintId}
                onChange={(e) => setSprintId(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">Backlog</option>
                {sprints
                  .filter((s) => s.status !== 'completed')
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.status})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Assignee / CLI
              </label>
              <select
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Initial Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {TASK_STATUSES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          </>
          )}

          <div>
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">Labels</span>
            <div className="mt-1.5">
              <LabelPicker value={labels} onChange={setLabels} />
            </div>
          </div>

          {!isEpicType && (
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Target Git Branch (optional)
            </label>
            <input
              type="text"
              value={repoBranch}
              onChange={(e) => setRepoBranch(e.target.value)}
              placeholder="feat/agent-webhook-retry"
              className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          )}

          {!isEpicType && selectedMember?.kind === 'agent' && (
            <label className="flex items-center gap-2.5 pt-1 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={queueImmediately}
                onChange={(e) => setQueueImmediately(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              Queue immediately for local n8n pickup ({selectedMember.name})
            </label>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? 'Creating...' : isEpicType ? 'Create Epic' : 'Create Issue'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

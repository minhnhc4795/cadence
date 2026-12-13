import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Play, Plus } from 'lucide-react';
import type { Sprint, SprintStatus, Task, TaskStatus, TeamMember } from '../shared/types.ts';
import { TASK_STATUSES, isDelivered, isSprintReadyToClose } from '../shared/workflow.ts';
import { LabelChips } from './LabelPicker.tsx';
import { MemberAvatar } from './MemberAvatar.tsx';

interface BacklogSprintsViewProps {
  sprints: Sprint[];
  tasks: Task[];
  members: TeamMember[];
  onSelectTask: (task: Task) => void;
  onUpdateTask: (
    taskId: string,
    patch: Partial<{
      sprintId: string | null;
      assigneeId: string | null;
      status: TaskStatus;
      storyPoints: number;
      pipelineState: Task['pipelineState'];
    }>
  ) => Promise<void>;
  onCreateSprint: (payload: {
    name: string;
    goal: string;
    startDate: string;
    endDate: string;
  }) => Promise<void>;
  onUpdateSprintStatus: (sprintId: string, status: SprintStatus) => Promise<void>;
  onOpenCreateTask: (defaultSprintId: string | null) => void;
}


const STORY_POINTS = [1, 2, 3, 5, 8, 13];

export function BacklogSprintsView({
  sprints,
  tasks,
  members,
  onSelectTask,
  onUpdateTask,
  onCreateSprint,
  onUpdateSprintStatus,
  onOpenCreateTask,
}: BacklogSprintsViewProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [showNewSprint, setShowNewSprint] = useState(false);
  const [showCompleted, setShowCompleted] = useState(false);

  const defaultStart = new Date().toISOString().slice(0, 10);
  const defaultEnd = new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);
  const [sprintName, setSprintName] = useState(`Sprint ${sprints.length + 12}`);
  const [sprintGoal, setSprintGoal] = useState('');
  const [startDate, setStartDate] = useState(defaultStart);
  const [endDate, setEndDate] = useState(defaultEnd);
  const [submittingSprint, setSubmittingSprint] = useState(false);

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  const activeAndPlanned = useMemo(
    () =>
      sprints
        .filter((s) => s.status !== 'completed')
        .sort((a, b) => (a.status === 'active' ? -1 : b.status === 'active' ? 1 : a.startDate.localeCompare(b.startDate))),
    [sprints]
  );

  const completedSprints = useMemo(
    () => sprints.filter((s) => s.status === 'completed').reverse(),
    [sprints]
  );

  // Epics live in the Epics view; the backlog holds the tickets.
  const backlogTasks = useMemo(() => tasks.filter((t) => t.sprintId === null && t.type !== 'epic'), [tasks]);
  const epicKeys = useMemo(
    () => new Map(tasks.filter((t) => t.type === 'epic').map((t) => [t.id, t])),
    [tasks]
  );

  function toggleSection(id: string) {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  async function handleCreateSprintSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!sprintName.trim()) return;
    setSubmittingSprint(true);
    try {
      await onCreateSprint({
        name: sprintName.trim(),
        goal: sprintGoal.trim(),
        startDate,
        endDate,
      });
      setShowNewSprint(false);
      setSprintGoal('');
      setSprintName(`Sprint ${sprints.length + 13}`);
    } finally {
      setSubmittingSprint(false);
    }
  }

  function renderTaskRow(task: Task) {
    const assignee = task.assigneeId ? memberMap.get(task.assigneeId) : undefined;
    const isAgent = assignee?.kind === 'agent';

    return (
      <div
        key={task.id}
        className="grid grid-cols-12 items-center gap-3 border-t border-slate-100 px-4 py-2.5 text-sm transition-colors hover:bg-slate-50/90 dark:border-slate-800/80 dark:hover:bg-slate-800/40"
      >
        {/* Key + Title */}
        <button
          type="button"
          onClick={() => onSelectTask(task)}
          className="col-span-12 flex min-w-0 items-center gap-3 text-left lg:col-span-5"
        >
          <span className="w-16 shrink-0 font-mono text-xs font-medium text-slate-500 dark:text-slate-400">
            {task.key}
          </span>
          <span className="truncate font-medium text-slate-900 hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400">
            {task.title}
          </span>
          {task.parentId && epicKeys.get(task.parentId) && (
            <span
              title={`Epic: ${epicKeys.get(task.parentId)!.title}`}
              className="hidden shrink-0 rounded bg-violet-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-violet-700 md:inline dark:bg-violet-950/50 dark:text-violet-300"
            >
              {epicKeys.get(task.parentId)!.key}
            </span>
          )}
          <LabelChips labels={task.labels} className="hidden shrink-0 flex-nowrap xl:flex" />
        </button>

        {/* Status */}
        <div className="col-span-4 lg:col-span-2">
          <select
            value={task.status}
            onChange={(e) => onUpdateTask(task.id, { status: e.target.value as TaskStatus })}
            aria-label={`Status for ${task.key}`}
            className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {TASK_STATUSES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        {/* Assignee / CLI Agent */}
        <div className="col-span-4 flex items-center gap-2 lg:col-span-2">
          <MemberAvatar member={assignee} size="sm" />
          <select
            value={task.assigneeId ?? ''}
            onChange={(e) =>
              onUpdateTask(task.id, { assigneeId: e.target.value ? e.target.value : null })
            }
            aria-label={`Assignee for ${task.key}`}
            className="w-full min-w-0 truncate rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <option value="">Unassigned</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>

        {/* Sprint Mover */}
        <div className="col-span-4 lg:col-span-2">
          <select
            value={task.sprintId ?? ''}
            onChange={(e) =>
              onUpdateTask(task.id, { sprintId: e.target.value ? e.target.value : null })
            }
            aria-label={`Sprint for ${task.key}`}
            className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <option value="">Backlog</option>
            {activeAndPlanned.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        {/* Story Points + Queue Action */}
        <div className="col-span-12 flex items-center justify-end gap-2 lg:col-span-1">
          {isAgent && !isDelivered(task.status) && task.pipelineState !== 'queued' && task.pipelineState !== 'running' && (
            <button
              type="button"
              onClick={() => onUpdateTask(task.id, { pipelineState: 'queued' })}
              title="Queue for local n8n agent pipeline"
              className="inline-flex h-7 w-7 items-center justify-center rounded text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/60"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <select
            value={task.storyPoints}
            onChange={(e) => onUpdateTask(task.id, { storyPoints: Number(e.target.value) })}
            aria-label={`Story points for ${task.key}`}
            className="w-14 rounded border border-slate-200 bg-white px-1.5 py-1 text-right font-mono text-xs tabular-nums text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {STORY_POINTS.map((pts) => (
              <option key={pts} value={pts}>
                {pts}p
              </option>
            ))}
          </select>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Backlog &amp; Sprint Planning
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Organize upcoming sprints, assign work to engineers or CLI agents, and queue tasks for
            local n8n pipelines.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowNewSprint((v) => !v)}
            className="whitespace-nowrap shrink-0 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            {showNewSprint ? 'Close Form' : 'Create Sprint'}
          </button>
          <button
            type="button"
            onClick={() => onOpenCreateTask(null)}
            className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Backlog Issue
          </button>
        </div>
      </div>

      {/* Inline Create Sprint Form */}
      {showNewSprint && (
        <form
          onSubmit={handleCreateSprintSubmit}
          className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            New Planned Sprint
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Sprint Name
              </label>
              <input
                type="text"
                required
                value={sprintName}
                onChange={(e) => setSprintName(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div className="md:col-span-1">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Start Date
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div className="md:col-span-1">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                End Date
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div className="md:col-span-4">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Sprint Goal
              </label>
              <input
                type="text"
                value={sprintGoal}
                onChange={(e) => setSprintGoal(e.target.value)}
                placeholder="e.g. Ship automated n8n agent routing with regression coverage"
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewSprint(false)}
              className="rounded-md px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingSprint}
              className="rounded-md bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {submittingSprint ? 'Creating...' : 'Save Sprint'}
            </button>
          </div>
        </form>
      )}

      {/* Active & Planned Sprints */}
      {activeAndPlanned.map((sprint) => {
        const sprintTasks = tasks.filter((t) => t.sprintId === sprint.id);
        const isCollapsed = Boolean(collapsed[sprint.id]);
        const donePts = sprintTasks
          .filter((t) => isDelivered(t.status))
          .reduce((s, t) => s + t.storyPoints, 0);
        const readyToClose = isSprintReadyToClose(sprintTasks);
        const notReady = sprintTasks.filter((t) => !isDelivered(t.status)).length;
        const totalPts = sprintTasks.reduce((s, t) => s + t.storyPoints, 0);

        return (
          <section
            key={sprint.id}
            className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
              <button
                type="button"
                onClick={() => toggleSection(sprint.id)}
                className="flex items-center gap-2.5 text-left"
              >
                {isCollapsed ? (
                  <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
                )}
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {sprint.name}
                    </h2>
                    <span className="text-xs text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span
                      className={`text-xs font-medium ${
                        sprint.status === 'active'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {sprint.status === 'active' ? 'Active' : 'Planned'}
                    </span>
                    <span className="text-xs text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      {sprintTasks.length} issues · {donePts}/{totalPts} pts
                    </span>
                    <span className="text-xs text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-xs tabular-nums text-slate-400">
                      {sprint.startDate} to {sprint.endDate}
                    </span>
                  </div>
                  {sprint.goal && (
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{sprint.goal}</p>
                  )}
                </div>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenCreateTask(sprint.id)}
                  className="whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Add Issue
                </button>
                {sprint.status === 'planned' ? (
                  <button
                    type="button"
                    onClick={() => onUpdateSprintStatus(sprint.id, 'active')}
                    className="whitespace-nowrap rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
                  >
                    Start Sprint
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onUpdateSprintStatus(sprint.id, 'completed')}
                    title={
                      readyToClose
                        ? 'Every issue is Ready to Release or Done. Completing releases them to Done.'
                        : `${notReady} issue${notReady === 1 ? '' : 's'} not yet Ready to Release will move back to the backlog. Ready to Release issues move to Done.`
                    }
                    className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium ${
                      readyToClose
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {readyToClose ? 'Release & Close Sprint' : 'Complete Sprint'}
                  </button>
                )}
              </div>
            </div>

            {!isCollapsed && (
              <div>
                {sprintTasks.length === 0 ? (
                  <div className="border-t border-slate-100 px-4 py-6 text-center text-xs text-slate-400 dark:border-slate-800">
                    No issues planned in {sprint.name} yet. Move items from Backlog below or add a new
                    issue.
                  </div>
                ) : (
                  sprintTasks.map(renderTaskRow)
                )}
              </div>
            )}
          </section>
        );
      })}

      {/* Product Backlog Section */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <button
            type="button"
            onClick={() => toggleSection('backlog')}
            className="flex items-center gap-2.5 text-left"
          >
            {collapsed['backlog'] ? (
              <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
            )}
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Backlog</h2>
              <span className="text-xs text-slate-400" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {backlogTasks.length} issues ·{' '}
                {backlogTasks.reduce((s, t) => s + t.storyPoints, 0)} pts
              </span>
            </div>
          </button>
          <button
            type="button"
            onClick={() => onOpenCreateTask(null)}
            className="whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/60"
          >
            New Backlog Item
          </button>
        </div>

        {!collapsed['backlog'] && (
          <div>
            {backlogTasks.length === 0 ? (
              <div className="border-t border-slate-100 px-4 py-6 text-center text-xs text-slate-400 dark:border-slate-800">
                Backlog is clear. Create an issue or push one via POST /api/v1/tasks.
              </div>
            ) : (
              backlogTasks.map(renderTaskRow)
            )}
          </div>
        )}
      </section>

      {/* Completed Sprints History Toggle */}
      {completedSprints.length > 0 && (
        <div className="pt-2">
          <button
            type="button"
            onClick={() => setShowCompleted((v) => !v)}
            className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          >
            {showCompleted
              ? 'Hide Completed Sprints'
              : `Show Completed Sprints (${completedSprints.length})`}
          </button>

          {showCompleted && (
            <div className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
              {completedSprints.map((sprint) => (
                <div
                  key={sprint.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 text-sm"
                >
                  <div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {sprint.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {sprint.goal || 'Completed cycle'}
                    </div>
                  </div>
                  <div className="flex items-center gap-4 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                    <span>
                      {sprint.startDate} to {sprint.endDate}
                    </span>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {sprint.completedPoints}/{sprint.committedPoints} pts delivered
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

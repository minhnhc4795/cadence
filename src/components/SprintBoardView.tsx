import { useMemo, useState } from 'react';
import { ArrowRight, Play, Plus, Search } from 'lucide-react';
import type { Sprint, Task, TaskPriority, TaskStatus, TeamMember } from '../shared/types.ts';
import { STATUS_LABELS, TASK_STATUSES, isDelivered, isSprintReadyToClose, isWip, nextStatus } from '../shared/workflow.ts';
import { LabelChips } from './LabelPicker.tsx';
import { MemberAvatar } from './MemberAvatar.tsx';

interface SprintBoardViewProps {
  activeSprint: Sprint | null;
  tasks: Task[];
  members: TeamMember[];
  onSelectTask: (task: Task) => void;
  onMoveStatus: (taskId: string, status: TaskStatus) => Promise<void>;
  onQueueForN8n: (task: Task) => Promise<void>;
  onOpenCreateTask: (defaultSprintId: string | null, defaultStatus?: TaskStatus) => void;
}

const COLUMNS = TASK_STATUSES.map((s) => ({ ...s, nextStatus: nextStatus(s.id) }));

const PRIORITY_TEXT: Record<TaskPriority, { label: string; className: string }> = {
  urgent: { label: 'Urgent', className: 'text-red-600 dark:text-red-400 font-medium' },
  high: { label: 'High', className: 'text-amber-700 dark:text-amber-400 font-medium' },
  medium: { label: 'Medium', className: 'text-slate-500 dark:text-slate-400' },
  low: { label: 'Low', className: 'text-slate-400 dark:text-slate-500' },
};

const PIPELINE_LABEL: Record<Task['pipelineState'], { text: string; className: string } | null> = {
  idle: null,
  queued: { text: 'Queued for n8n', className: 'text-blue-600 dark:text-blue-400' },
  claimed: { text: 'Claimed by runner', className: 'text-blue-600 dark:text-blue-400' },
  running: { text: 'Agent CLI running', className: 'text-amber-700 dark:text-amber-400' },
  completed: { text: 'Agent run complete', className: 'text-emerald-700 dark:text-emerald-400' },
  failed: { text: 'Agent run failed', className: 'text-red-600 dark:text-red-400' },
};

export function SprintBoardView({
  activeSprint,
  tasks,
  members,
  onSelectTask,
  onMoveStatus,
  onQueueForN8n,
  onOpenCreateTask,
}: SprintBoardViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState<'all' | 'agents' | 'humans' | string>('all');
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<TaskStatus | null>(null);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  const sprintTasks = useMemo(() => {
    if (!activeSprint) return [];
    return tasks.filter((t) => t.sprintId === activeSprint.id);
  }, [tasks, activeSprint]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sprintTasks.filter((task) => {
      if (q) {
        const match =
          task.key.toLowerCase().includes(q) ||
          task.title.toLowerCase().includes(q) ||
          task.repoBranch.toLowerCase().includes(q) ||
          task.labels.some((l) => l.toLowerCase().includes(q));
        if (!match) return false;
      }

      if (assigneeFilter === 'agents') {
        const m = task.assigneeId ? memberMap.get(task.assigneeId) : undefined;
        return m?.kind === 'agent';
      }
      if (assigneeFilter === 'humans') {
        const m = task.assigneeId ? memberMap.get(task.assigneeId) : undefined;
        return m?.kind === 'human';
      }
      if (assigneeFilter !== 'all') {
        return task.assigneeId === assigneeFilter;
      }
      return true;
    });
  }, [sprintTasks, searchQuery, assigneeFilter, memberMap]);

  const totalPoints = sprintTasks.reduce((s, t) => s + t.storyPoints, 0);
  const donePoints = sprintTasks
    .filter((t) => isDelivered(t.status))
    .reduce((s, t) => s + t.storyPoints, 0);
  const completionPct = totalPoints > 0 ? Math.round((donePoints / totalPoints) * 100) : 0;
  const wipCount = sprintTasks.filter(isWip).length;
  const readyToClose = isSprintReadyToClose(sprintTasks);

  async function handleDrop(status: TaskStatus) {
    setDragOverCol(null);
    if (!draggedTaskId) return;
    const task = sprintTasks.find((t) => t.id === draggedTaskId);
    setDraggedTaskId(null);
    if (!task || task.status === status) return;
    setBusyTaskId(task.id);
    try {
      await onMoveStatus(task.id, status);
    } finally {
      setBusyTaskId(null);
    }
  }

  if (!activeSprint) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          No Active Sprint Running
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">
          Start a planned sprint from Backlog &amp; Sprints to activate the Kanban board and track
          real-time team velocity.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Sprint Context Header */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-end lg:justify-between dark:border-slate-800">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-emerald-700 dark:text-emerald-400">Active Sprint</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {activeSprint.startDate} to {activeSprint.endDate}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums" title="Delivered: Ready to Release + Done">
              {donePoints}/{totalPoints} pts delivered ({completionPct}%)
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums" title="In Progress, or an agent run queued, claimed or running">
              WIP {wipCount}
            </span>
            {readyToClose && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-emerald-700 dark:text-emerald-400">Ready to close</span>
              </>
            )}
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {activeSprint.name}
          </h1>
          {activeSprint.goal && (
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{activeSprint.goal}</p>
          )}
        </div>

        {/* Single-line progress bar + filters */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter issues, keys, branches..."
              aria-label="Filter sprint issues"
              className="h-9 w-56 rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div
            className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80"
            role="group"
            aria-label="Filter by assignee type"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'agents', label: 'CLI Agents' },
                { id: 'humans', label: 'Engineers' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAssigneeFilter(opt.id)}
                className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  assigneeFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={
              assigneeFilter === 'all' || assigneeFilter === 'agents' || assigneeFilter === 'humans'
                ? ''
                : assigneeFilter
            }
            onChange={(e) => setAssigneeFilter(e.target.value || 'all')}
            aria-label="Filter by specific member or CLI agent"
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <option value="">All Members &amp; CLIs</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Kanban board: one column per workflow status, scrolls sideways */}
      <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-3">
        {COLUMNS.map((col) => {
          const colTasks = filteredTasks.filter((t) => t.status === col.id);
          const colPoints = colTasks.reduce((sum, t) => sum + t.storyPoints, 0);
          const isOver = dragOverCol === col.id;

          return (
            <section
              key={col.id}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverCol(col.id);
              }}
              onDragLeave={() => setDragOverCol((prev) => (prev === col.id ? null : prev))}
              onDrop={() => handleDrop(col.id)}
              aria-label={`${col.label} column`}
              className={`flex min-h-[420px] w-72 shrink-0 flex-col rounded-lg border p-3 transition-colors ${
                isOver
                  ? 'border-blue-500 bg-blue-50/40 dark:border-blue-500 dark:bg-blue-950/20'
                  : 'border-slate-200/80 bg-slate-100/60 dark:border-slate-800 dark:bg-slate-900/50'
              }`}
            >
              {/* Column Header */}
              <div className="mb-3 flex items-start justify-between px-1">
                <div className="min-w-0" title={col.description}>
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {col.label}
                    </h2>
                    <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      {colTasks.length} · {colPoints} pts
                    </span>
                  </div>
                  <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">→ {col.handledBy}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenCreateTask(activeSprint.id, col.id)}
                  title={`Add issue to ${col.label}`}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {/* Column Cards */}
              <div className="flex flex-1 flex-col gap-2.5">
                {colTasks.length === 0 ? (
                  <div className="flex flex-1 items-center justify-center rounded-md border border-dashed border-slate-200 px-4 py-8 text-center text-xs text-slate-400 dark:border-slate-800 dark:text-slate-500">
                    Drop an issue here or add one
                  </div>
                ) : (
                  colTasks.map((task) => {
                    const assignee = task.assigneeId ? memberMap.get(task.assigneeId) : undefined;
                    const prio = PRIORITY_TEXT[task.priority];
                    const pipeInfo = PIPELINE_LABEL[task.pipelineState];
                    const isBusy = busyTaskId === task.id;
                    const canQueue =
                      assignee?.kind === 'agent' &&
                      !isDelivered(task.status) &&
                      task.pipelineState !== 'queued' &&
                      task.pipelineState !== 'running';

                    return (
                      <article
                        key={task.id}
                        draggable
                        onDragStart={() => setDraggedTaskId(task.id)}
                        onDragEnd={() => {
                          setDraggedTaskId(null);
                          setDragOverCol(null);
                        }}
                        onClick={() => onSelectTask(task)}
                        className={`group cursor-pointer rounded-md border border-slate-200 bg-white p-3.5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700 ${
                          isBusy ? 'opacity-60' : ''
                        }`}
                      >
                        {/* Quiet 1-line unboxed metadata kicker */}
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <div className="flex items-center gap-1.5 truncate">
                            <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                              {task.key}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className={prio.className}>{prio.label}</span>
                          </div>
                          <span className="shrink-0 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {task.storyPoints} pts
                          </span>
                        </div>

                        {/* Title */}
                        <h3 className="mt-2 text-sm font-medium leading-snug text-slate-900 dark:text-slate-100">
                          {task.title}
                        </h3>

                        <LabelChips labels={task.labels} className="mt-2" />

                        {/* Optional agent pipeline state / branch line */}
                        {(pipeInfo || task.repoBranch) && (
                          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                            {pipeInfo && (
                              <span className={`font-medium ${pipeInfo.className}`}>
                                {pipeInfo.text}
                              </span>
                            )}
                            {pipeInfo && task.repoBranch && (
                              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                                ·
                              </span>
                            )}
                            {task.repoBranch && (
                              <span className="max-w-[180px] truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {task.repoBranch}
                              </span>
                            )}
                          </div>
                        )}

                        {/* Card Footer: Assignee + Fast Actions */}
                        <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800/80">
                          <div className="flex min-w-0 items-center gap-2">
                            <MemberAvatar member={assignee} size="sm" />
                            <span className="truncate text-xs text-slate-600 dark:text-slate-400">
                              {assignee ? assignee.name : 'Unassigned'}
                            </span>
                          </div>

                          <div
                            className="flex shrink-0 items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {canQueue && (
                              <button
                                type="button"
                                onClick={async () => {
                                  setBusyTaskId(task.id);
                                  try {
                                    await onQueueForN8n(task);
                                  } finally {
                                    setBusyTaskId(null);
                                  }
                                }}
                                title="Queue task for local n8n agent pipeline"
                                className="inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] font-medium text-blue-600 transition-colors hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/60"
                              >
                                <Play className="h-3 w-3" aria-hidden="true" />
                                <span className="whitespace-nowrap">Queue</span>
                              </button>
                            )}
                            {col.nextStatus && (
                              <button
                                type="button"
                                onClick={async () => {
                                  setBusyTaskId(task.id);
                                  try {
                                    await onMoveStatus(task.id, col.nextStatus!);
                                  } finally {
                                    setBusyTaskId(null);
                                  }
                                }}
                                title={`Advance to ${STATUS_LABELS[col.nextStatus]}`}
                                className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                              >
                                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

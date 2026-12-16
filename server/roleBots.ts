import type { Task } from '../src/shared/types.ts';
import { epicProgress, isDelivered } from '../src/shared/workflow.ts';
import type { WorkspaceStore } from './store.ts';

// 'release' is not a bot: the worker packs the codebase and the PO/BA lockers (cadence-pack).
type Role = 'po' | 'ba' | 'sm' | 'bug-police' | 'qc' | 'tech-lead' | 'release';

export function nextRole(before: Task | null, task: Task, auditPassed = false): Role | undefined {
  if (task.type === 'epic') {
    if (before?.epicState === task.epicState) return;
    if (task.epicState === 'idea') return 'po';
    // 'proposed' waits for a human; approving it (active) hands it to the BA.
    if (task.epicState === 'active') return 'ba';
    return;
  }
  if (auditPassed && task.status === 'in_review') return 'qc';
  if (before?.status === task.status && !(task.status === 'ready' && task.sprintId && before.sprintId !== task.sprintId)) return;
  switch (task.status) {
    case 'backlog': return 'ba';
    case 'ready': return 'sm';
    case 'in_review': return 'bug-police';
    case 'ready_to_merge': return 'tech-lead';
  }
}

export function createRoleBots(
  store: Pick<WorkspaceStore, 'findProject' | 'listChildren' | 'listTasks'>,
  /** Until when the worker has no agent quota (ms epoch), 0 when it has some. */
  quotaPausedUntil: () => number = () => 0,
) {
  const base = process.env.N8N_ROLE_BOTS_URL?.trim().replace(/\/+$/, '');
  const token = process.env.N8N_ROLE_BOTS_TOKEN?.trim();
  const projects = new Set(process.env.N8N_ROLE_BOTS_PROJECTS?.toUpperCase().split(',').map(key => key.trim()));
  const pending = new Set<string>();
  // Wake-ups held while the worker has no quota: a bot started then would only wait or fail.
  const deferred = new Map<string, { projectId: string; role: Role; taskKey?: string }>();

  // Each role scans its project. Batch bursts of changes, but allow another wake-up
  // while the worker is running so a ticket arriving after its scan isn't lost.
  function wake(projectId: string, role: Role, taskKey?: string) {
    if (!base || !token) return;
    const key = projectId + '/' + role;
    // 'release' packs files on the worker and starts no agent CLI.
    if (role !== 'release' && quotaPausedUntil() > Date.now()) {
      if (!deferred.has(key)) console.log('No agent quota: holding role wake-up', key);
      deferred.set(key, { projectId, role, taskKey });
      return;
    }
    if (pending.has(key)) return;
    pending.add(key);
    setTimeout(async () => {
      pending.delete(key);
      try {
        const project = await store.findProject(projectId);
        if (!project || !projects.has(project.key) || project.archivedAt) return;
        const response = await fetch(`${base}/${project.key}/${role}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Cadence-Bot-Token': token },
          body: JSON.stringify({ event: 'role.wake', projectKey: project.key, role, taskKey }),
          signal: AbortSignal.timeout(10000),
          redirect: 'error',
        });
        if (!response.ok) console.error('Role webhook failed', key, response.status);
      } catch {
        console.error('Role webhook unavailable', key);
      }
    }, 500);
  }

  function changed(before: Task | null, task: Task, auditPassed = false) {
    if (!base || !token) return;
    const role = nextRole(before, task, auditPassed);
    if (role) wake(task.projectId, role, task.key);
    // A Dev run that failed keeps its status but frees a WIP slot: the SM retries or dispatches the next one.
    if (task.pipelineState === 'failed' && before?.pipelineState !== 'failed' && task.status === 'in_progress') {
      wake(task.projectId, 'sm', task.key);
    }
    if (task.type === 'epic' || before?.status === task.status) return;
    const parent = task.parentId;
    if (parent && isDelivered(task.status) && (!before || !isDelivered(before.status))) {
      void store.listChildren(parent).then(children => {
        if (epicProgress(parent, children).allDelivered) wake(task.projectId, 'po', task.key);
      }).catch(() => console.error('Cannot check epic progress', parent));
    }
    // Freeing a WIP slot can unblock a ready ticket without changing its status.
    if (before?.status === 'in_progress' && before.sprintId && role !== 'sm') {
      void store.listTasks(task.projectId).then(tasks => {
        if (tasks.some(t => (t.sprintId === before.sprintId || t.sprintId === null) && t.status === 'ready')) wake(task.projectId, 'sm');
      }).catch(() => console.error('Cannot check ready tasks', task.projectId));
    }
  }

  /** Sends the wake-ups held for quota, once each, when the worker has quota again. */
  function resume() {
    if (!deferred.size || quotaPausedUntil() > Date.now()) return;
    const held = [...deferred.values()];
    deferred.clear();
    for (const w of held) wake(w.projectId, w.role, w.taskKey);
  }

  /** Whether role webhooks are configured for this project key. */
  const canWake = (projectKey: string) => Boolean(base && token && projects.has(projectKey.toUpperCase()));

  return { changed, wake, canWake, resume };
}

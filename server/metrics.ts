import type { BurndownPoint, Sprint, Task, TaskStatus, TeamMember, VelocitySnapshot } from '../src/shared/types.ts';
import { REMAINING_STATUSES, TASK_STATUS_IDS, isDelivered, isSprintReadyToClose, isWip } from '../src/shared/workflow.ts';

const sumPoints = (tasks: Task[]) => tasks.reduce((sum, t) => sum + t.storyPoints, 0);

/** Live committed/completed counts for sprints that still hold tasks; frozen history otherwise. */
export function hydrateSprints(sprints: Sprint[], tasks: Task[]): Sprint[] {
  return sprints.map((sprint) => {
    const sprintTasks = tasks.filter((t) => t.sprintId === sprint.id);
    if (sprintTasks.length === 0) return sprint;
    return {
      ...sprint,
      committedPoints: sumPoints(sprintTasks),
      completedPoints: sumPoints(sprintTasks.filter((t) => isDelivered(t.status))),
    };
  });
}

/** Velocity for one project. `sprints` and `tasks` must already be filtered to that project. */
export function computeVelocity(rawSprints: Sprint[], tasks: Task[], members: TeamMember[]): VelocitySnapshot {
  const memberMap = new Map(members.map((m) => [m.id, m]));
  const sprints = hydrateSprints(rawSprints, tasks);

  const sprintRows = sprints
    .filter((s) => s.status === 'completed' || s.status === 'active')
    .map((s) => {
      const sprintTasks = tasks.filter((t) => t.sprintId === s.id);
      let agentCompleted = s.historicalAgentPoints ?? 0;
      let humanCompleted = s.historicalHumanPoints ?? 0;

      if (sprintTasks.length > 0) {
        agentCompleted = 0;
        humanCompleted = 0;
        for (const task of sprintTasks) {
          if (!isDelivered(task.status)) continue;
          const assignee = task.assigneeId ? memberMap.get(task.assigneeId) : undefined;
          if (assignee?.kind === 'agent') agentCompleted += task.storyPoints;
          else humanCompleted += task.storyPoints;
        }
      }

      const committed = s.committedPoints;
      const completed = s.completedPoints;
      return {
        sprintId: s.id,
        sprintName: s.name,
        status: s.status,
        committedPoints: committed,
        completedPoints: completed,
        agentCompletedPoints: agentCompleted,
        humanCompletedPoints: humanCompleted,
        completionRate: committed > 0 ? Math.round((completed / committed) * 100) : 0,
      };
    });

  const completedRows = sprintRows.filter((r) => r.status === 'completed');
  const averageVelocity =
    completedRows.length > 0
      ? Math.round(completedRows.reduce((acc, r) => acc + r.completedPoints, 0) / completedRows.length)
      : 0;

  const totalDone = sprintRows.reduce((acc, r) => acc + r.completedPoints, 0);
  const totalAgent = sprintRows.reduce((acc, r) => acc + r.agentCompletedPoints, 0);
  const agentSharePercent = totalDone > 0 ? Math.round((totalAgent / totalDone) * 100) : 0;

  const activeSprint = sprints.find((s) => s.status === 'active') ?? null;
  const activeTasks = activeSprint ? tasks.filter((t) => t.sprintId === activeSprint.id) : [];
  const pointsByStatus = Object.fromEntries(
    TASK_STATUS_IDS.map((status) => [status, sumPoints(activeTasks.filter((t) => t.status === status))])
  ) as Record<TaskStatus, number>;

  const totalPoints = sumPoints(activeTasks);
  const completedPoints = sumPoints(activeTasks.filter((t) => isDelivered(t.status)));
  const remainingPoints = REMAINING_STATUSES.reduce((sum, s) => sum + pointsByStatus[s], 0);
  const remainingNow = Math.max(0, totalPoints - completedPoints);
  const totalDays = 10;
  const currentDayIndex = 5;
  const burndown: BurndownPoint[] = [];
  for (let day = 1; day <= totalDays; day++) {
    const ideal = Math.max(0, Math.round(totalPoints * (1 - (day - 1) / (totalDays - 1))));
    const remaining =
      day < currentDayIndex
        ? Math.round(totalPoints - completedPoints * ((day - 1) / (currentDayIndex - 1)))
        : remainingNow;
    burndown.push({ day: `Day ${day}`, remaining, ideal });
  }

  const agentBreakdown = members.map((member) => {
    const memberTasks = tasks.filter((t) => t.assigneeId === member.id);
    const done = memberTasks.filter((t) => isDelivered(t.status));
    const active = memberTasks.filter((t) => !isDelivered(t.status) && t.sprintId !== null);
    return {
      id: member.id,
      name: member.name,
      role: member.role,
      kind: member.kind,
      cliKind: member.cliKind,
      completedPoints: sumPoints(done),
      activePoints: sumPoints(active),
      completedTasks: done.length,
      activeTasks: active.length,
    };
  });

  return {
    sprints: sprintRows,
    averageVelocity,
    agentSharePercent,
    activeSprintProgress: {
      sprintId: activeSprint?.id ?? null,
      sprintName: activeSprint?.name ?? 'No Active Sprint',
      totalPoints,
      completedPoints,
      remainingPoints,
      pointsByStatus,
      totalTasks: activeTasks.length,
      doneTasks: activeTasks.filter((t) => isDelivered(t.status)).length,
      wipTasks: activeTasks.filter(isWip).length,
      readyToClose: isSprintReadyToClose(activeTasks),
      burndown,
    },
    agentBreakdown,
  };
}

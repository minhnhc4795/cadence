/** The seven workflow statuses, in order. Labels, owners and rules live in ./workflow.ts. */
export type TaskStatus =
  | 'backlog'
  | 'ready'
  | 'in_progress'
  | 'in_review'
  | 'ready_to_merge'
  | 'ready_to_release'
  | 'done';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskType = 'story' | 'bug' | 'task' | 'chore';
export type AgentCliKind = 'codex' | 'claude-code' | 'agy';
export type AssigneeKind = 'human' | 'agent';
export type PipelineState = 'idle' | 'queued' | 'claimed' | 'running' | 'completed' | 'failed';
export type SprintStatus = 'planned' | 'active' | 'completed';

export interface Project {
  id: string;
  key: string;
  name: string;
  description: string;
  /** Repo folder under the agent worker's repos root (e.g. `audiobook-pipeline`); empty = the worker's default workspace. */
  repoPath: string;
  createdAt: string;
}

export interface TeamMember {
  id: string;
  name: string;
  role: string;
  kind: AssigneeKind;
  cliKind?: AgentCliKind;
  avatarUrl?: string;
  cliBinary?: string;
}

export interface AgentRunMeta {
  agentCli: AgentCliKind;
  startedAt: string;
  finishedAt?: string;
  summary?: string;
  exitCode?: number;
  workflowRunId?: string;
  usage?: AgentRunUsage;
}

/**
 * What one agent CLI run consumed, as cadence-run reads it from the CLI's JSON output.
 * A field the CLI does not report is absent, never 0 (Codex and agy report no cost).
 */
export interface AgentRunUsage {
  durationMs?: number;
  inputTokens?: number;
  /** Part of inputTokens served from the prompt cache. */
  cachedInputTokens?: number;
  outputTokens?: number;
  /** Thinking / reasoning tokens, when reported separately from outputTokens. */
  reasoningTokens?: number;
  totalTokens?: number;
  costUsd?: number;
  numTurns?: number;
  model?: string;
}

export type AgentRunOutcome = 'succeeded' | 'failed';

/** One reported agent run: the telemetry record behind the Agent Usage view. */
export interface AgentRun extends AgentRunUsage {
  id: string;
  projectId: string;
  taskId: string | null;
  taskKey: string;
  agentCli: AgentCliKind;
  outcome: AgentRunOutcome;
  exitCode?: number;
  workflowRunId?: string;
  branch?: string;
  startedAt?: string;
  finishedAt: string;
}

export interface Task {
  id: string;
  projectId: string;
  key: string;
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
  prUrl: string;
  pipelineState: PipelineState;
  lastAgentRun?: AgentRunMeta;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface BurndownPoint {
  day: string;
  remaining: number;
  ideal: number;
}

export interface Sprint {
  id: string;
  projectId: string;
  name: string;
  goal: string;
  status: SprintStatus;
  startDate: string;
  endDate: string;
  committedPoints: number;
  completedPoints: number;
  historicalAgentPoints?: number;
  historicalHumanPoints?: number;
  burndown?: BurndownPoint[];
}

export interface ActivityEvent {
  id: string;
  projectId: string | null;
  timestamp: string;
  actorName: string;
  actorKind: 'human' | 'agent' | 'n8n';
  agentCli?: AgentCliKind;
  action: string;
  taskKey?: string;
  taskId?: string;
  details?: string;
}

export interface ApiTokenPublic {
  id: string;
  name: string;
  prefix: string;
  agentCli: AgentCliKind | 'n8n' | 'all';
  createdAt: string;
  lastUsedAt: string | null;
}

export interface SprintVelocityRow {
  sprintId: string;
  sprintName: string;
  status: SprintStatus;
  committedPoints: number;
  completedPoints: number;
  agentCompletedPoints: number;
  humanCompletedPoints: number;
  completionRate: number;
}

export interface AgentThroughputRow {
  id: string;
  name: string;
  role: string;
  kind: AssigneeKind;
  cliKind?: AgentCliKind;
  completedPoints: number;
  activePoints: number;
  completedTasks: number;
  activeTasks: number;
}

export interface VelocitySnapshot {
  sprints: SprintVelocityRow[];
  averageVelocity: number;
  agentSharePercent: number;
  activeSprintProgress: {
    sprintId: string | null;
    sprintName: string;
    totalPoints: number;
    /** Points delivered: ready_to_release + done. */
    completedPoints: number;
    /** Points still to do: ready, in_progress, in_review, ready_to_merge. */
    remainingPoints: number;
    pointsByStatus: Record<TaskStatus, number>;
    totalTasks: number;
    /** Tickets in ready_to_release or done. */
    doneTasks: number;
    /** Tickets in progress or with an agent run queued, claimed or running. */
    wipTasks: number;
    /** Every ticket is ready_to_release or done. */
    readyToClose: boolean;
    burndown: BurndownPoint[];
  };
  agentBreakdown: AgentThroughputRow[];
}

export interface WorkspaceState {
  projects: Project[];
  members: TeamMember[];
  sprints: Sprint[];
  tasks: Task[];
  activities: ActivityEvent[];
  /** Most recent agent runs, newest first (capped server-side). */
  agentRuns: AgentRun[];
  velocityByProject: Record<string, VelocitySnapshot>;
  tokens: ApiTokenPublic[];
  envTokenConfigured: boolean;
}

export interface ProjectScopedPayload {
  projectId: string;
  velocity: VelocitySnapshot;
}

export type RealtimeMessage =
  | { type: 'init'; payload: WorkspaceState }
  | { type: 'project:created'; payload: ProjectScopedPayload & { project: Project } }
  | { type: 'project:updated'; payload: { project: Project } }
  | { type: 'project:deleted'; payload: { projectId: string } }
  | { type: 'task:created'; payload: ProjectScopedPayload & { task: Task } }
  | { type: 'task:updated'; payload: ProjectScopedPayload & { task: Task } }
  | { type: 'task:deleted'; payload: ProjectScopedPayload & { taskId: string } }
  | { type: 'sprint:created'; payload: ProjectScopedPayload & { sprint: Sprint } }
  | { type: 'sprint:updated'; payload: ProjectScopedPayload & { sprint: Sprint; sprints: Sprint[]; tasks: Task[] } }
  | { type: 'activity:created'; payload: ActivityEvent }
  | { type: 'run:recorded'; payload: AgentRun }
  | { type: 'tokens:updated'; payload: ApiTokenPublic[] };

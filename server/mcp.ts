import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { TeamMember } from '../src/shared/types.ts';
import { LABEL_GROUPS, LABELS, MAX_LABEL_LENGTH, MAX_LABELS, TASK_STATUSES, TASK_STATUS_IDS } from '../src/shared/workflow.ts';

/**
 * Cadence MCP server. Every tool calls the dashboard's own /api/v1 REST API with the caller's
 * Agent API Token, so MCP writes get the same validation, activity log and realtime updates
 * as any other agent call. One server instance serves one stateless Streamable HTTP request.
 */
export interface CadenceMcpContext {
  /** Origin of the local REST API, e.g. http://127.0.0.1:3000. */
  apiOrigin: string;
  /** The caller's raw Agent API Token, already verified by the route. */
  token: string;
  getMembers: () => TeamMember[];
}

const status = z
  .enum(TASK_STATUS_IDS)
  .describe(
    'Workflow status: ' +
      TASK_STATUSES.map((s) => `${s.id} (${s.description} Next: ${s.handledBy})`).join('; ')
  );

const labelGuide = LABEL_GROUPS.map(
  (g) => `${g.title} (${g.rule}): ${LABELS.filter((l) => l.group === g.id).map((l) => l.id).join(', ')}`
).join('. ');
const priority = z.enum(['low', 'medium', 'high', 'urgent']);
const taskType = z.enum(['story', 'bug', 'task', 'chore']);
const agentCli = z.enum(['codex', 'claude-code', 'agy']);
const pipelineState = z.enum(['idle', 'queued', 'claimed', 'running', 'completed', 'failed']);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

const projectRef = z
  .string()
  .describe('Project key (e.g. CAD) or id. May be omitted while the workspace has exactly one project.');

const taskFields = {
  description: z.string().max(2000).optional().describe('Markdown description, max 2000 chars.'),
  status: status.optional(),
  priority: priority.optional(),
  type: taskType.optional(),
  storyPoints: z.number().int().min(0).max(100).optional(),
  sprintId: z.string().nullable().optional().describe('Sprint id; null moves the task to the backlog.'),
  assigneeId: z.string().nullable().optional().describe('Member id from cadence_list_members; null unassigns.'),
  agentCli: agentCli
    .optional()
    .describe('Agent CLI doing the work: assigns the task to that agent (unless assigneeId is given) and is credited in the activity feed.'),
  labels: z
    .array(z.string().max(MAX_LABEL_LENGTH))
    .max(MAX_LABELS)
    .optional()
    .describe(`Up to ${MAX_LABELS} labels, lowercased, max ${MAX_LABEL_LENGTH} chars each. Replaces the existing labels. ${labelGuide}.`),
  repoBranch: z.string().max(100).optional(),
  prUrl: z.union([z.string().url(), z.literal("")]).optional().describe("http(s) pull request URL; empty string clears it."),
  pipelineState: pipelineState.optional().describe('Set "queued" to hand the task to the local n8n runner.'),
};

type Query = Record<string, string | number | boolean | string[] | undefined>;

export function createCadenceMcpServer(ctx: CadenceMcpContext): McpServer {
  const server = new McpServer(
    { name: 'cadence', version: '1.0.0' },
    {
      instructions:
        'Cadence is a sprint board. Work is grouped in projects (key such as CAD); tasks have issue keys like CAD-12. ' +
        'Start with cadence_list_projects. Tasks without sprintId go to the backlog. ' +
        `Tasks move through ${TASK_STATUS_IDS.join(' -> ')}. ` +
        'Use cadence_list_members for assignee ids, or pass agentCli to assign an agent CLI.',
    }
  );

  async function api(method: string, path: string, { query, body }: { query?: Query; body?: unknown } = {}) {
    const url = new URL(`/api/v1${path}`, ctx.apiOrigin);
    for (const [k, v] of Object.entries(query ?? {})) {
      if (Array.isArray(v)) v.forEach((item) => url.searchParams.append(k, item));
      else if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    }
    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${ctx.token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const text = await response.text();
    let data: unknown = text;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      // keep the raw text
    }
    if (!response.ok) {
      const message =
        data && typeof data === 'object' && 'error' in data ? String((data as { error: unknown }).error) : text;
      throw new Error(`Cadence API ${response.status}: ${message}`);
    }
    return data;
  }

  /** Runs a call and returns its JSON as tool output; API errors become tool errors the agent can read. */
  async function run(call: () => Promise<unknown>) {
    try {
      const data = await call();
      return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text' as const, text: err instanceof Error ? err.message : String(err) }],
      };
    }
  }

  const readOnly = { readOnlyHint: true, openWorldHint: false };
  const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

  // ---- Projects ----
  server.registerTool(
    'cadence_list_projects',
    { title: 'List projects', description: 'List all projects with their keys.', annotations: readOnly },
    () => run(() => api('GET', '/projects'))
  );

  server.registerTool(
    'cadence_create_project',
    {
      title: 'Create project',
      description: 'Create a project. The key prefixes its issue keys (KEY-1, KEY-2...).',
      inputSchema: {
        key: z.string().regex(/^[A-Z][A-Z0-9]{1,9}$/, '2-10 chars, uppercase letters/digits, starts with a letter'),
        name: z.string().min(1).max(80),
        description: z.string().max(500).optional(),
        repoPath: z
          .string()
          .max(200)
          .optional()
          .describe("Repo folder under the agent worker's repos root (e.g. audiobook-pipeline); empty = default workspace"),
      },
      annotations: write,
    },
    (args) => run(() => api('POST', '/projects', { body: args }))
  );

  // ---- Members ----
  server.registerTool(
    'cadence_list_members',
    {
      title: 'List members',
      description: 'List workspace members (humans and agent CLIs) with the ids used as assigneeId.',
      annotations: readOnly,
    },
    () => run(async () => ({ members: ctx.getMembers() }))
  );

  // ---- Tasks ----
  server.registerTool(
    'cadence_list_tasks',
    {
      title: 'List tasks',
      description: 'List tasks, newest first, optionally filtered.',
      inputSchema: {
        project: projectRef.optional(),
        sprintId: z.string().optional(),
        backlog: z.boolean().optional().describe('Only tasks not in a sprint.'),
        status: status.optional(),
        pipelineState: pipelineState.optional(),
        agentCli: agentCli.optional().describe('Only tasks assigned to this agent CLI.'),
        label: z
          .array(z.string().min(1))
          .optional()
          .describe('Label filters, all must hold: "code-only" keeps tasks with that label, "-epic" drops tasks with it.'),
      },
      annotations: readOnly,
    },
    (args) => run(() => api('GET', '/tasks', { query: args }))
  );

  server.registerTool(
    'cadence_get_task',
    {
      title: 'Get task',
      description: 'Read one task by issue key (e.g. CAD-12) or id.',
      inputSchema: { idOrKey: z.string().min(1) },
      annotations: readOnly,
    },
    ({ idOrKey }) => run(() => api('GET', `/tasks/${encodeURIComponent(idOrKey)}`))
  );

  server.registerTool(
    'cadence_create_task',
    {
      title: 'Create task',
      description:
        'Create a task in a project. Without sprintId it goes to the backlog. Defaults: status backlog, priority medium, type task, 3 points.',
      inputSchema: {
        project: projectRef.optional().describe('Project key or id. Not needed when sprintId is given.'),
        title: z.string().min(1).max(180),
        ...taskFields,
      },
      annotations: write,
    },
    (args) => run(() => api('POST', '/tasks', { body: args }))
  );

  server.registerTool(
    'cadence_update_task',
    {
      title: 'Update task',
      description: 'Update fields of a task. Only the fields given change.',
      inputSchema: {
        idOrKey: z.string().min(1).describe('Issue key (e.g. CAD-12) or id.'),
        title: z.string().min(1).max(180).optional(),
        ...taskFields,
        summary: z.string().max(500).optional().describe('Short note on what was done; recorded with agentCli as the last agent run.'),
      },
      annotations: { ...write, idempotentHint: true },
    },
    ({ idOrKey, ...patch }) => run(() => api('PATCH', `/tasks/${encodeURIComponent(idOrKey)}`, { body: patch }))
  );

  server.registerTool(
    'cadence_delete_task',
    {
      title: 'Delete task',
      description: 'Permanently delete a task.',
      inputSchema: { idOrKey: z.string().min(1), agentCli: agentCli.optional() },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    ({ idOrKey, agentCli: cli }) =>
      run(() => api('DELETE', `/tasks/${encodeURIComponent(idOrKey)}`, { body: cli ? { agentCli: cli } : {} }))
  );

  // ---- Sprints ----
  server.registerTool(
    'cadence_list_sprints',
    {
      title: 'List sprints',
      description: 'List sprints with live point counts.',
      inputSchema: { project: projectRef.optional() },
      annotations: readOnly,
    },
    (args) => run(() => api('GET', '/sprints', { query: args }))
  );

  server.registerTool(
    'cadence_create_sprint',
    {
      title: 'Create sprint',
      description: 'Create a planned sprint. Dates default to today and two weeks later.',
      inputSchema: {
        project: projectRef.optional(),
        name: z.string().min(1).max(80),
        goal: z.string().max(240).optional(),
        startDate: date.optional(),
        endDate: date.optional(),
      },
      annotations: write,
    },
    (args) => run(() => api('POST', '/sprints', { body: args }))
  );

  server.registerTool(
    'cadence_update_sprint',
    {
      title: 'Update sprint',
      description: 'Rename a sprint, change its goal or dates, or start (active) / complete it. A project has one active sprint.',
      inputSchema: {
        sprintId: z.string().min(1),
        name: z.string().min(1).max(80).optional(),
        goal: z.string().max(240).optional(),
        status: z.enum(['planned', 'active', 'completed']).optional(),
        startDate: date.optional(),
        endDate: date.optional(),
      },
      annotations: write,
    },
    ({ sprintId, ...patch }) => run(() => api('PATCH', `/sprints/${encodeURIComponent(sprintId)}`, { body: patch }))
  );

  server.registerTool(
    'cadence_get_velocity',
    {
      title: 'Get velocity',
      description: 'Velocity history and active sprint burndown of a project.',
      inputSchema: { project: projectRef.optional() },
      annotations: readOnly,
    },
    (args) => run(() => api('GET', '/velocity', { query: args }))
  );

  server.registerTool(
    'cadence_list_agent_runs',
    {
      title: 'List agent runs',
      description:
        'Usage telemetry of agent CLI runs, newest first, with totals: tokens, duration, outcome, and cost where the CLI reports it (Claude Code only).',
      inputSchema: {
        project: projectRef.optional(),
        task: z.string().max(64).optional().describe('Task key or id'),
        agentCli: agentCli.optional(),
        limit: z.number().int().min(1).max(2000).optional(),
      },
      annotations: readOnly,
    },
    (args) => run(() => api('GET', '/runs', { query: args }))
  );

  return server;
}

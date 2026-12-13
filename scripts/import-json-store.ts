// One-time import of a pre-Supabase Cadence store (data/cadence-store.json) into Supabase.
//
//   bun scripts/import-json-store.ts <path/to/cadence-store.json> [--replace]
//
// The old single-project workspace becomes one project with its original key, issue numbers,
// sprints, tasks, activity and API tokens (hashed, so existing agent tokens keep working).
// --replace first deletes a project with the same key, e.g. the demo project seeded on first start.
import fs from 'node:fs';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config();

/* eslint-disable @typescript-eslint/no-explicit-any */
type Legacy = {
  projectKey: string;
  projectName: string;
  nextIssueNumber: number;
  members: any[];
  sprints: any[];
  tasks: any[];
  activities: any[];
  tokens: any[];
};

const [file] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const replace = process.argv.includes('--replace');
if (!file) {
  console.error('Usage: bun scripts/import-json-store.ts <cadence-store.json> [--replace]');
  process.exit(1);
}

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}

const legacy = JSON.parse(fs.readFileSync(file, 'utf8')) as Legacy;
if (!legacy.projectKey || !Array.isArray(legacy.tasks) || !Array.isArray(legacy.sprints)) {
  console.error(`${file} does not look like a Cadence JSON store.`);
  process.exit(1);
}

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const projectId = `prj-${legacy.projectKey.toLowerCase()}`;

async function run(what: string, query: PromiseLike<{ error: { message: string } | null }>) {
  const { error } = await query;
  if (error) throw new Error(`${what}: ${error.message}`);
}

const { data: existing, error: lookupError } = await db.from('projects').select('id').eq('key', legacy.projectKey);
if (lookupError) throw new Error(lookupError.message);
if (existing && existing.length > 0) {
  if (!replace) {
    console.error(`Project ${legacy.projectKey} already exists. Re-run with --replace to delete it and import.`);
    process.exit(1);
  }
  await run('Delete existing project', db.from('projects').delete().eq('key', legacy.projectKey));
}

await run(
  'Members',
  db.from('members').upsert(
    legacy.members.map((m) => ({
      id: m.id,
      name: m.name,
      role: m.role ?? '',
      kind: m.kind,
      cli_kind: m.cliKind ?? null,
      cli_binary: m.cliBinary ?? null,
      avatar_url: m.avatarUrl ?? null,
    }))
  )
);
await run(
  'Project',
  db.from('projects').insert({
    id: projectId,
    key: legacy.projectKey,
    name: legacy.projectName || legacy.projectKey,
    next_issue_number: legacy.nextIssueNumber,
  })
);
if (legacy.sprints.length > 0) {
  await run(
    'Sprints',
    db.from('sprints').insert(
      legacy.sprints.map((s) => ({
        id: s.id,
        project_id: projectId,
        name: s.name,
        goal: s.goal ?? '',
        status: s.status,
        start_date: s.startDate,
        end_date: s.endDate,
        committed_points: s.committedPoints ?? 0,
        completed_points: s.completedPoints ?? 0,
        historical_agent_points: s.historicalAgentPoints ?? null,
        historical_human_points: s.historicalHumanPoints ?? null,
      }))
    )
  );
}
if (legacy.tasks.length > 0) {
  await run(
    'Tasks',
    db.from('tasks').insert(
      legacy.tasks.map((t) => ({
        id: t.id,
        project_id: projectId,
        key: t.key,
        title: t.title,
        description: t.description ?? '',
        status: t.status,
        priority: t.priority,
        type: t.type,
        story_points: t.storyPoints,
        sprint_id: t.sprintId,
        assignee_id: t.assigneeId,
        labels: t.labels ?? [],
        repo_branch: t.repoBranch ?? '',
        pr_url: t.prUrl ?? '',
        pipeline_state: t.pipelineState,
        last_agent_run: t.lastAgentRun ?? null,
        created_at: t.createdAt,
        updated_at: t.updatedAt,
        completed_at: t.completedAt,
      }))
    )
  );
}
if (legacy.activities.length > 0) {
  await run(
    'Activity',
    db.from('activities').upsert(
      legacy.activities.map((a) => ({
        id: a.id,
        project_id: projectId,
        occurred_at: a.timestamp,
        actor_name: a.actorName,
        actor_kind: a.actorKind,
        agent_cli: a.agentCli ?? null,
        action: a.action,
        task_key: a.taskKey ?? null,
        task_id: a.taskId ?? null,
        details: a.details ?? null,
      }))
    )
  );
}
if (legacy.tokens?.length > 0) {
  await run(
    'API tokens',
    db.from('api_tokens').upsert(
      legacy.tokens.map((t) => ({
        id: t.id,
        name: t.name,
        prefix: t.prefix,
        token_hash: t.tokenHash,
        agent_cli: t.agentCli,
        created_at: t.createdAt,
        last_used_at: t.lastUsedAt,
      })),
      { onConflict: 'token_hash' }
    )
  );
}

console.log(
  `Imported ${legacy.projectKey}: ${legacy.sprints.length} sprints, ${legacy.tasks.length} tasks, ` +
    `${legacy.activities.length} activities, ${legacy.tokens?.length ?? 0} tokens.`
);
console.log('Restart the dashboard so it reloads members: docker compose restart cadence');

-- Usage telemetry: one row per agent CLI run that n8n reports (complete or failed).
-- Token counts come from each CLI's JSON output via cadence-run; cost_usd only when the CLI
-- reports it (Claude Code does, Codex and agy do not). Unknown values stay null, never 0.
create table if not exists public.agent_runs (
  id text primary key,
  project_id text not null references public.projects (id) on delete cascade,
  -- Runs outlive their task, so usage history survives a deleted issue.
  task_id text references public.tasks (id) on delete set null,
  task_key text not null,
  agent_cli text not null check (agent_cli in ('codex', 'claude-code', 'agy')),
  outcome text not null check (outcome in ('succeeded', 'failed')),
  exit_code integer,
  workflow_run_id text,
  branch text,
  model text,
  started_at timestamptz,
  finished_at timestamptz not null default now(),
  duration_ms bigint check (duration_ms is null or duration_ms >= 0),
  input_tokens bigint check (input_tokens is null or input_tokens >= 0),
  cached_input_tokens bigint check (cached_input_tokens is null or cached_input_tokens >= 0),
  output_tokens bigint check (output_tokens is null or output_tokens >= 0),
  reasoning_tokens bigint check (reasoning_tokens is null or reasoning_tokens >= 0),
  total_tokens bigint check (total_tokens is null or total_tokens >= 0),
  cost_usd numeric(12, 6) check (cost_usd is null or cost_usd >= 0),
  num_turns integer check (num_turns is null or num_turns >= 0)
);

create index if not exists agent_runs_project_finished_idx on public.agent_runs (project_id, finished_at desc);
create index if not exists agent_runs_task_idx on public.agent_runs (task_id);

alter table public.agent_runs enable row level security;
revoke all on public.agent_runs from anon, authenticated;
grant all on public.agent_runs to service_role;

notify pgrst, 'reload schema';

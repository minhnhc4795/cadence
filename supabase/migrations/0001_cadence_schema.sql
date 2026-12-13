-- Cadence schema. Idempotent: the `migrate` service in supabase/docker-compose.yml
-- runs every file in this folder, in name order, on each `docker compose up`.

create table if not exists public.projects (
  id text primary key,
  key text not null unique check (key ~ '^[A-Z][A-Z0-9]{1,9}$'),
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '',
  next_issue_number integer not null default 1 check (next_issue_number > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.members (
  id text primary key,
  name text not null,
  role text not null default '',
  kind text not null check (kind in ('human', 'agent')),
  cli_kind text check (cli_kind in ('codex', 'claude-code', 'agy')),
  cli_binary text,
  avatar_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.sprints (
  id text primary key,
  project_id text not null references public.projects (id) on delete cascade,
  name text not null,
  goal text not null default '',
  status text not null default 'planned' check (status in ('planned', 'active', 'completed')),
  start_date date not null,
  end_date date not null,
  committed_points integer not null default 0,
  completed_points integer not null default 0,
  historical_agent_points integer,
  historical_human_points integer,
  created_at timestamptz not null default now()
);

create index if not exists sprints_project_idx on public.sprints (project_id);
-- At most one active sprint per project.
create unique index if not exists sprints_one_active_per_project
  on public.sprints (project_id) where status = 'active';

create table if not exists public.tasks (
  id text primary key,
  project_id text not null references public.projects (id) on delete cascade,
  key text not null unique,
  title text not null,
  description text not null default '',
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'in_review', 'done')),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  type text not null default 'task' check (type in ('story', 'bug', 'task', 'chore')),
  story_points integer not null default 3 check (story_points between 0 and 40),
  sprint_id text references public.sprints (id) on delete set null,
  assignee_id text references public.members (id) on delete set null,
  labels text[] not null default '{}',
  repo_branch text not null default '',
  pr_url text not null default '',
  pipeline_state text not null default 'idle'
    check (pipeline_state in ('idle', 'queued', 'claimed', 'running', 'completed', 'failed')),
  last_agent_run jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists tasks_project_idx on public.tasks (project_id);
create index if not exists tasks_sprint_idx on public.tasks (sprint_id);
create index if not exists tasks_queue_idx on public.tasks (created_at) where pipeline_state = 'queued';

create table if not exists public.activities (
  id text primary key,
  project_id text references public.projects (id) on delete cascade,
  occurred_at timestamptz not null default now(),
  actor_name text not null,
  actor_kind text not null check (actor_kind in ('human', 'agent', 'n8n')),
  agent_cli text,
  action text not null,
  task_key text,
  task_id text,
  details text
);

create index if not exists activities_recent_idx on public.activities (occurred_at desc);

create table if not exists public.api_tokens (
  id text primary key,
  name text not null,
  prefix text not null,
  token_hash text not null unique,
  agent_cli text not null check (agent_cli in ('codex', 'claude-code', 'agy', 'n8n', 'all')),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

-- Reserve the next issue number of a project atomically.
create or replace function public.cadence_next_issue_number(p_project_id text)
returns integer
language sql
as $$
  update public.projects
     set next_issue_number = next_issue_number + 1
   where id = p_project_id
  returning next_issue_number - 1;
$$;

-- Claim one queued task for an agent CLI. Concurrent n8n runners never get the same task.
-- p_task_ref claims a specific task (id or key); otherwise the oldest queued task wins.
create or replace function public.cadence_claim_next_task(
  p_project_id text default null,
  p_agent_cli text default null,
  p_task_ref text default null,
  p_workflow_run_id text default null
)
returns table (task_id text, agent_cli text)
language plpgsql
as $$
declare
  v_task public.tasks%rowtype;
  v_assignee public.members%rowtype;
  v_cli text;
  v_agent_id text;
  v_now timestamptz := now();
begin
  if p_task_ref is not null then
    select t.* into v_task
      from public.tasks t
     where lower(t.id) = lower(p_task_ref) or lower(t.key) = lower(p_task_ref)
     for update skip locked;
  else
    select t.* into v_task
      from public.tasks t
      left join public.members m on m.id = t.assignee_id
     where t.pipeline_state = 'queued'
       and t.status <> 'done'
       and (p_project_id is null or t.project_id = p_project_id)
       and (p_agent_cli is null or m.cli_kind = p_agent_cli)
     order by t.created_at asc
     limit 1
     for update of t skip locked;
  end if;

  if not found then
    return;
  end if;

  select m.* into v_assignee from public.members m where m.id = v_task.assignee_id;

  v_cli := coalesce(
    p_agent_cli,
    case when v_assignee.kind = 'agent' then v_assignee.cli_kind end,
    'claude-code'
  );

  select m.id into v_agent_id
    from public.members m
   where m.kind = 'agent' and m.cli_kind = v_cli
   order by m.created_at
   limit 1;

  update public.tasks
     set assignee_id = coalesce(v_agent_id, assignee_id),
         status = 'in_progress',
         pipeline_state = 'running',
         completed_at = null,
         updated_at = v_now,
         last_agent_run = jsonb_build_object(
           'agentCli', v_cli,
           'startedAt', to_char(v_now at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'summary', 'Claimed by local n8n pipeline; executing CLI runner.',
           'workflowRunId', coalesce(p_workflow_run_id, 'n8n-' || substr(md5(random()::text), 1, 6))
         )
   where id = v_task.id;

  task_id := v_task.id;
  agent_cli := v_cli;
  return next;
end;
$$;

-- Only the dashboard server (service_role key) may touch Cadence data.
-- RLS is on with no policies, so the anon and authenticated roles see nothing.
alter table public.projects enable row level security;
alter table public.members enable row level security;
alter table public.sprints enable row level security;
alter table public.tasks enable row level security;
alter table public.activities enable row level security;
alter table public.api_tokens enable row level security;

revoke all on public.projects, public.members, public.sprints, public.tasks, public.activities, public.api_tokens
  from anon, authenticated;
grant all on public.projects, public.members, public.sprints, public.tasks, public.activities, public.api_tokens
  to service_role;

revoke execute on function public.cadence_next_issue_number(text) from public, anon, authenticated;
revoke execute on function public.cadence_claim_next_task(text, text, text, text) from public, anon, authenticated;
grant execute on function public.cadence_next_issue_number(text) to service_role;
grant execute on function public.cadence_claim_next_task(text, text, text, text) to service_role;

notify pgrst, 'reload schema';

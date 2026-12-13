-- Reviews: Bug Police audits and QC runs recorded against a ticket's repoBranch commit.
-- A review is append-only; its findings carry their own state (open -> fixed / wont_fix / spun_off).
-- A finding spun off into its own backlog ticket points at it, and that ticket points back
-- through tasks.found_in_task_id ("Found in CAD-12").
alter table public.tasks
  add column if not exists found_in_task_id text references public.tasks (id) on delete set null;

create table if not exists public.task_reviews (
  id text primary key,
  project_id text not null references public.projects (id) on delete cascade,
  task_id text not null references public.tasks (id) on delete cascade,
  kind text not null check (kind in ('audit', 'qc')),
  verdict text not null check (verdict in ('pass', 'fail')),
  reviewer text not null default '',
  agent_cli text check (agent_cli is null or agent_cli in ('codex', 'claude-code', 'agy')),
  commit_sha text not null default '',
  branch text not null default '',
  summary text not null default '',
  evidence text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists task_reviews_task_idx on public.task_reviews (task_id, created_at desc);
create index if not exists task_reviews_project_idx on public.task_reviews (project_id, created_at desc);

create table if not exists public.review_findings (
  id text primary key,
  review_id text not null references public.task_reviews (id) on delete cascade,
  task_id text not null references public.tasks (id) on delete cascade,
  severity text not null check (severity in ('low', 'medium', 'high', 'urgent')),
  title text not null,
  detail text not null default '',
  file text not null default '',
  line integer check (line is null or line > 0),
  evidence text not null default '',
  state text not null default 'open' check (state in ('open', 'fixed', 'wont_fix', 'spun_off')),
  spun_off_task_id text references public.tasks (id) on delete set null,
  resolution_note text not null default '',
  position integer not null default 0,
  updated_at timestamptz not null default now()
);

create index if not exists review_findings_review_idx on public.review_findings (review_id, position);
create index if not exists review_findings_task_open_idx on public.review_findings (task_id) where state = 'open';

alter table public.task_reviews enable row level security;
alter table public.review_findings enable row level security;
revoke all on public.task_reviews, public.review_findings from anon, authenticated;
grant all on public.task_reviews, public.review_findings to service_role;

notify pgrst, 'reload schema';

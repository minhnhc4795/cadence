-- Lockers: each knowledge bot (PO, BA) of a project keeps a journal and a knowledge base here.
--   journal   one dated entry per run: what the bot looked at, decided and why.
--   knowledge a durable note, one per (project, role, title), rewritten as understanding improves
--             (domain, competitors, users, use cases, business rules, glossary).
-- Entries carry a bge-m3 embedding (1024 dimensions) for semantic search; without one (embedding
-- service down) they are still found by full-text search.
-- When the project is released and archived, the worker packs the lockers into the release bundle
-- with the codebase; the server then sets archived_at and drops the embeddings to free resources.
create extension if not exists vector with schema extensions;

create table if not exists public.bot_lockers (
  id text primary key,
  project_id text not null references public.projects (id) on delete cascade,
  role text not null check (role in ('po', 'ba')),
  kind text not null check (kind in ('journal', 'knowledge')),
  title text not null,
  body text not null default '',
  tags text[] not null default '{}',
  task_key text,
  embedding extensions.vector(1024),
  search tsvector generated always as (
    setweight(to_tsvector('simple', coalesce(title, '')), 'A') || to_tsvector('simple', coalesce(body, ''))
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  bundle text
);

create index if not exists bot_lockers_project_idx on public.bot_lockers (project_id, role, kind, created_at desc);
create index if not exists bot_lockers_search_idx on public.bot_lockers using gin (search);
create index if not exists bot_lockers_embedding_idx on public.bot_lockers
  using hnsw (embedding extensions.vector_cosine_ops);
-- One live knowledge note per title and role; archived ones may repeat.
create unique index if not exists bot_lockers_knowledge_title_idx on public.bot_lockers (project_id, role, lower(title))
  where kind = 'knowledge' and archived_at is null;

alter table public.bot_lockers enable row level security;
grant all on public.bot_lockers to service_role;

-- Nearest live entries to a query embedding. p_role null = both lockers.
create or replace function public.cadence_match_lockers(
  p_project_id text,
  p_embedding extensions.vector(1024),
  p_role text default null,
  p_kind text default null,
  p_limit int default 8
)
returns table (id text, role text, kind text, title text, body text, tags text[], task_key text,
               created_at timestamptz, updated_at timestamptz, score double precision)
language sql stable
set search_path = public, extensions
as $$
  select l.id, l.role, l.kind, l.title, l.body, l.tags, l.task_key, l.created_at, l.updated_at,
         1 - (l.embedding <=> p_embedding) as score
  from public.bot_lockers l
  where l.project_id = p_project_id
    and l.archived_at is null
    and l.embedding is not null
    and (p_role is null or l.role = p_role)
    and (p_kind is null or l.kind = p_kind)
  order by l.embedding <=> p_embedding
  limit greatest(1, least(p_limit, 50));
$$;

grant execute on function public.cadence_match_lockers(text, extensions.vector, text, text, int) to service_role;

-- A released project is archived: read-only for the bots, its lockers packed into a bundle.
-- release_requested_at: a human asked for the release; only then may the worker archive the project.
alter table public.projects
  add column if not exists release_requested_at timestamptz,
  add column if not exists archived_at timestamptz,
  add column if not exists release_bundle text;

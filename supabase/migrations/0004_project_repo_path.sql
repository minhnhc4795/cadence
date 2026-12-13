-- Each project names the repo its agent runs work on: a folder under the agent worker's repos
-- root (AGENT_REPOS, mounted at /repos), e.g. 'audiobook-pipeline'. Empty means the worker's
-- default workspace (/workspace), as before.
alter table public.projects
  add column if not exists repo_path text not null default ''
  constraint projects_repo_path_check check (
    char_length(repo_path) <= 200
    and repo_path ~ '^([A-Za-z0-9][A-Za-z0-9._-]*(/[A-Za-z0-9][A-Za-z0-9._-]*)*)?$'
  );

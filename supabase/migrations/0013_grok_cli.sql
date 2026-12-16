-- Grok Build (xAI) joins the agent CLIs. The CLI checks are rebuilt with 'grok' added; dropping
-- and re-adding them by name keeps this safe to run again.
alter table public.members drop constraint if exists members_cli_kind_check;
alter table public.members
  add constraint members_cli_kind_check check (cli_kind in ('codex', 'claude-code', 'agy', 'grok'));

alter table public.api_tokens drop constraint if exists api_tokens_agent_cli_check;
alter table public.api_tokens
  add constraint api_tokens_agent_cli_check check (agent_cli in ('codex', 'claude-code', 'agy', 'grok', 'n8n', 'all'));

alter table public.agent_runs drop constraint if exists agent_runs_agent_cli_check;
alter table public.agent_runs
  add constraint agent_runs_agent_cli_check check (agent_cli in ('codex', 'claude-code', 'agy', 'grok'));

alter table public.task_reviews drop constraint if exists task_reviews_agent_cli_check;
alter table public.task_reviews
  add constraint task_reviews_agent_cli_check check (agent_cli is null or agent_cli in ('codex', 'claude-code', 'agy', 'grok'));

notify pgrst, 'reload schema';

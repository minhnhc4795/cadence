-- The worker account (cadence-auth) a run used: "default" or a named Codex/agy login. Null for
-- runs reported before multi-account workers, and for Claude Code.
alter table public.agent_runs add column if not exists agent_account text;

notify pgrst, 'reload schema';

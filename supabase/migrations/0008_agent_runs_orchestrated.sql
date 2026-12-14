-- Runs of tasks labelled orchestrate (the agent split the work across subagents), so
-- orchestrated and single-agent runs can be compared in the usage telemetry.
alter table public.agent_runs add column if not exists orchestrated boolean not null default false;

notify pgrst, 'reload schema';

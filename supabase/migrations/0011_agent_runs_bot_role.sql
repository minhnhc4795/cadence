-- Role bot runs (PO, BA, SM, Bug Police, QC, Tech Lead) share agent_runs with Dev task runs.
-- Null means a Dev task run; non-null names the role bot.
alter table public.agent_runs
  add column if not exists bot_role text
  check (bot_role is null or bot_role in ('po', 'ba', 'sm', 'bug-police', 'qc', 'tech-lead'));

notify pgrst, 'reload schema';

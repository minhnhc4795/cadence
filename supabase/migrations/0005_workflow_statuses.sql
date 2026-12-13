-- Seven-status delivery workflow: one status per hand-off between the automations
-- (BA, SM, Dev runner, Bug Police, QC, Tech Lead) and the human release.
--   backlog -> ready -> in_progress -> in_review -> ready_to_merge -> ready_to_release -> done
-- The old 'todo' status becomes 'backlog'.
alter table public.tasks drop constraint if exists tasks_status_check;

update public.tasks set status = 'backlog' where status = 'todo';

alter table public.tasks
  alter column status set default 'backlog',
  add constraint tasks_status_check check (
    status in ('backlog', 'ready', 'in_progress', 'in_review', 'ready_to_merge', 'ready_to_release', 'done')
  );

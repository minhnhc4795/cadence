-- Epics: the vision above the stories.
-- An epic is a task of type 'epic' with its own lifecycle (epic_state: idea -> active -> done / rejected)
-- instead of the delivery statuses. A human logs a rough idea, the PO shapes it, the BA splits it into
-- stories whose parent_id points at the epic. Epics are never in a sprint and never dispatched.
alter table public.tasks drop constraint if exists tasks_type_check;
alter table public.tasks
  add constraint tasks_type_check check (type in ('story', 'bug', 'task', 'chore', 'epic'));

alter table public.tasks
  add column if not exists parent_id text references public.tasks (id) on delete set null,
  add column if not exists epic_state text;

alter table public.tasks drop constraint if exists tasks_epic_state_check;
alter table public.tasks
  add constraint tasks_epic_state_check check (
    -- "is not null" matters: NULL in (...) is NULL, which a check constraint lets through.
    -- 'proposed' comes from 0009; it is listed here too, so a re-run after 0009 passes on its rows.
    (type = 'epic' and epic_state is not null and epic_state in ('idea', 'proposed', 'active', 'done', 'rejected'))
    or (type <> 'epic' and epic_state is null)
  );

-- An epic sits outside the sprint machinery: no sprint, no parent, no runner.
alter table public.tasks drop constraint if exists tasks_epic_shape_check;
alter table public.tasks
  add constraint tasks_epic_shape_check check (
    type <> 'epic' or (sprint_id is null and parent_id is null and pipeline_state = 'idle')
  );

alter table public.tasks drop constraint if exists tasks_parent_not_self_check;
alter table public.tasks
  add constraint tasks_parent_not_self_check check (parent_id is null or parent_id <> id);

create index if not exists tasks_parent_idx on public.tasks (parent_id) where parent_id is not null;

notify pgrst, 'reload schema';

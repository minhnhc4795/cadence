-- Epics: a 'proposed' state between idea and active. The PO shapes an idea, or brainstorms one from
-- research into products of the same domain, and proposes it; a human approves it (active) or rejects it.
alter table public.tasks drop constraint if exists tasks_epic_state_check;
alter table public.tasks
  add constraint tasks_epic_state_check check (
    -- "is not null" matters: NULL in (...) is NULL, which a check constraint lets through.
    (type = 'epic' and epic_state is not null and epic_state in ('idea', 'proposed', 'active', 'done', 'rejected'))
    or (type <> 'epic' and epic_state is null)
  );

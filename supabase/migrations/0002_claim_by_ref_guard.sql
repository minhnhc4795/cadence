-- Claiming a named task (p_task_ref) no longer hands out a task that a runner already holds.
-- The dashboard's n8n dispatch webhook claims by task key, so a repeated webhook delivery or a
-- status flip while the agent is still working must not start a second run of the same task.
create or replace function public.cadence_claim_next_task(
  p_project_id text default null,
  p_agent_cli text default null,
  p_task_ref text default null,
  p_workflow_run_id text default null
)
returns table (task_id text, agent_cli text)
language plpgsql
as $$
declare
  v_task public.tasks%rowtype;
  v_assignee public.members%rowtype;
  v_cli text;
  v_agent_id text;
  v_now timestamptz := now();
begin
  if p_task_ref is not null then
    select t.* into v_task
      from public.tasks t
     where (lower(t.id) = lower(p_task_ref) or lower(t.key) = lower(p_task_ref))
       and t.pipeline_state not in ('claimed', 'running')
       and t.status <> 'done'
     for update skip locked;
  else
    select t.* into v_task
      from public.tasks t
      left join public.members m on m.id = t.assignee_id
     where t.pipeline_state = 'queued'
       and t.status <> 'done'
       and (p_project_id is null or t.project_id = p_project_id)
       and (p_agent_cli is null or m.cli_kind = p_agent_cli)
     order by t.created_at asc
     limit 1
     for update of t skip locked;
  end if;

  if not found then
    return;
  end if;

  select m.* into v_assignee from public.members m where m.id = v_task.assignee_id;

  v_cli := coalesce(
    p_agent_cli,
    case when v_assignee.kind = 'agent' then v_assignee.cli_kind end,
    'claude-code'
  );

  select m.id into v_agent_id
    from public.members m
   where m.kind = 'agent' and m.cli_kind = v_cli
   order by m.created_at
   limit 1;

  update public.tasks
     set assignee_id = coalesce(v_agent_id, assignee_id),
         status = 'in_progress',
         pipeline_state = 'running',
         completed_at = null,
         updated_at = v_now,
         last_agent_run = jsonb_build_object(
           'agentCli', v_cli,
           'startedAt', to_char(v_now at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'summary', 'Claimed by local n8n pipeline; executing CLI runner.',
           'workflowRunId', coalesce(p_workflow_run_id, 'n8n-' || substr(md5(random()::text), 1, 6))
         )
   where id = v_task.id;

  task_id := v_task.id;
  agent_cli := v_cli;
  return next;
end;
$$;

revoke execute on function public.cadence_claim_next_task(text, text, text, text) from public, anon, authenticated;
grant execute on function public.cadence_claim_next_task(text, text, text, text) to service_role;

notify pgrst, 'reload schema';

-- Disposable local PostgreSQL ONLY, after all migrations. Every write is rolled back.
-- #133: resetting a permission deletes the per-person row, records who did it, and the person follows the role default again.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_user <> 'postgres' then raise exception 'Run in the disposable local database as postgres'; end if;
end $$;
create function pg_temp.expect_error(p_sql text, p_state text, p_message text) returns void language plpgsql as $$
declare v_state text; v_message text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
    if v_state <> p_state or v_message <> p_message then raise exception 'Unexpected failure: [%] %', v_state, v_message; end if;
    return;
  end;
  raise exception 'Expected failure [%] % but operation succeeded', p_state, p_message;
end $$;
create function pg_temp.as_user(p_id text) returns void language sql as $$ select set_config('request.jwt.claim.sub', p_id, true) $$;
insert into auth.users(id) values
 ('9c000000-0000-4000-a000-000000000001'), ('9c000000-0000-4000-a000-000000000002'), ('9c000000-0000-4000-a000-000000000003');
insert into public.staff(id, full_name, role, is_active) values
 ('9c000000-0000-4000-a000-000000000001', 'Clear Staff', 'sale', true),
 ('9c000000-0000-4000-a000-000000000002', 'Clear Executive', 'executive', true),
 ('9c000000-0000-4000-a000-000000000003', 'Clear Inactive', 'sale', false)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
do $$ begin
  if has_function_privilege('anon', 'public.sales_clear_capability(uuid,text,uuid)', 'execute') then raise exception 'anon may not execute'; end if;
end $$;

set local role authenticated;
select pg_temp.as_user('9c000000-0000-4000-a000-000000000001');
select pg_temp.expect_error($q$select public.sales_clear_capability('9c000000-0000-4000-a000-000000000001','case.view',gen_random_uuid())$q$, '42501', 'executive_required');
select pg_temp.as_user('9c000000-0000-4000-a000-000000000002');
select pg_temp.expect_error($q$select public.sales_clear_capability('9c000000-0000-4000-a000-000000000003','case.view',gen_random_uuid())$q$, '22023', 'active_staff_required');
-- case.view: default on, switched off here. refund.approve: default off, granted here.
select public.sales_set_capability('9c000000-0000-4000-a000-000000000001','case.view','all',false,gen_random_uuid());
select public.sales_set_capability('9c000000-0000-4000-a000-000000000001','refund.approve','all',true,gen_random_uuid());
select public.sales_clear_capability('9c000000-0000-4000-a000-000000000001','case.view','9c000000-0000-4000-a000-0000000000aa');
-- Replay, and a second reset with nothing left to reset: both succeed and add no event.
select public.sales_clear_capability('9c000000-0000-4000-a000-000000000001','case.view','9c000000-0000-4000-a000-0000000000aa');
select public.sales_clear_capability('9c000000-0000-4000-a000-000000000001','case.view',gen_random_uuid());
select pg_temp.expect_error($q$select public.sales_clear_capability('9c000000-0000-4000-a000-000000000001','refund.approve','9c000000-0000-4000-a000-0000000000aa')$q$, '22023', 'request_conflict');
select pg_temp.as_user('9c000000-0000-4000-a000-000000000001');
reset role; -- sales_allowed is not callable by authenticated; auth.uid() still reads the claim
do $$ begin
  if not private.sales_allowed('case.view') then raise exception 'case.view must be back on the default (on)'; end if;
  if not private.sales_allowed('refund.approve') then raise exception 'other overrides must stay'; end if;
end $$;
set local role authenticated;
select pg_temp.as_user('9c000000-0000-4000-a000-000000000002');
select public.sales_clear_capability('9c000000-0000-4000-a000-000000000001','refund.approve',gen_random_uuid());
select pg_temp.as_user('9c000000-0000-4000-a000-000000000001');
reset role; -- sales_allowed is not callable by authenticated; auth.uid() still reads the claim
do $$ begin
  if private.sales_allowed('refund.approve') then raise exception 'refund.approve must be back on the default (off)'; end if;
end $$;
reset role;
do $$ begin
  if exists(select 1 from private.sales_capabilities where staff_id = '9c000000-0000-4000-a000-000000000001') then raise exception 'a reset must leave no row'; end if;
  if (select array_agg(detail order by id) from private.sales_events where action = 'capability.clear' and actor_id = '9c000000-0000-4000-a000-000000000002') is distinct from array[
    '{"staff":"9c000000-0000-4000-a000-000000000001","action":"case.view","old":{"enabled":false,"scope":"all"}}'::jsonb,
    '{"staff":"9c000000-0000-4000-a000-000000000001","action":"refund.approve","old":{"enabled":true,"scope":"all"}}'::jsonb]
  then raise exception 'one event per row removed, with the old value'; end if;
end $$;
rollback;
\echo 'capability-clear ok'

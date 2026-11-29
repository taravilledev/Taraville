-- Disposable local PostgreSQL ONLY, after all migrations (supabase db reset on the local stack).
-- No remote execution. Fixtures and mutations roll back.
-- ADR 0068 Decision 4: a `staff` user is denied by every Lead, sales and walk-in path and sees only its own row.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_user <> 'postgres' then raise exception 'Run in the disposable local database as postgres'; end if;
end $$;

create function pg_temp.expect_error(p_sql text, p_state text, p_message text default null)
returns void language plpgsql as $$
declare v_state text; v_message text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
    if v_state <> p_state or (p_message is not null and v_message <> p_message) then
      raise exception 'Unexpected failure: [%] %, wanted [%] % for %', v_state, v_message, p_state, p_message, p_sql;
    end if;
    return;
  end;
  raise exception 'Expected failure [%] % but operation succeeded: %', p_state, p_message, p_sql;
end $$;
create function pg_temp.as_user(p_id text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_id, true)
$$;

insert into auth.users(id) values
 ('92000000-0000-4000-a000-000000000001'),
 ('92000000-0000-4000-a000-000000000002'),
 ('92000000-0000-4000-a000-000000000003'),
 ('92000000-0000-4000-a000-000000000004');
insert into public.staff(id, full_name, role, is_active) values
 ('92000000-0000-4000-a000-000000000001', 'Staff role Sale', 'sale', true),
 ('92000000-0000-4000-a000-000000000002', 'Staff role Executive', 'executive', true),
 ('92000000-0000-4000-a000-000000000003', 'Staff role Stock', 'staff', true),
 ('92000000-0000-4000-a000-000000000004', 'Staff role Stock inactive', 'staff', false)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;

do $$ begin
  perform pg_temp.expect_error($q$update public.staff set role = 'other' where id = '92000000-0000-4000-a000-000000000001'$q$, '23514');
end $$;

-- The Sale owns a BKP Lead with an active Project and a case, so the denials below hit real rows.
set local role authenticated;
select pg_temp.as_user('92000000-0000-4000-a000-000000000001');
do $$ declare v_lead public.leads; v_project public.projects; v_case jsonb;
begin
  select * into v_lead from public.walkin_create_lead_with_privacy(gen_random_uuid(), 'BAAN_KUNAPAP',
    '{"first_name":"Staff role fixture","phone":"0000000000"}', '{}',
    '92000000-0000-4000-a000-000000000001', 'walkin-live-2026-10-30.1', true, true, false);
  select * into v_project from public.walkin_open_project(v_lead.id, v_lead.version, gen_random_uuid());
  v_case := public.sales_create_case(v_lead.id, v_project.id, null, null, gen_random_uuid());
  perform set_config('staff.role.lead', v_lead.id::text, true);
  perform set_config('staff.role.project', v_project.id::text, true);
  perform set_config('staff.role.case', v_case->>'id', true);
  if (public.sales_bootstrap()->'actor'->>'role') <> 'sale'
    or jsonb_array_length(public.sales_cases_for_lead(v_lead.id)->'cases') <> 1
    or jsonb_array_length(public.sales_case_list(null, null, null)) < 1 then
    raise exception 'Sale regression: bootstrap, cases for lead or case list changed';
  end if;
end $$;

-- Executive regression: assign to a Sale and grant a case capability still work.
select pg_temp.as_user('92000000-0000-4000-a000-000000000002');
do $$ begin
  perform public.sales_assign_case(current_setting('staff.role.case')::uuid, 1,
    '92000000-0000-4000-a000-000000000001', gen_random_uuid());
  perform public.sales_set_capability('92000000-0000-4000-a000-000000000001', 'catalog.manage', 'all', true, gen_random_uuid());
  if (public.sales_bootstrap()->'actor'->>'role') <> 'executive' then raise exception 'Executive bootstrap changed'; end if;
  -- Grant targets: a staff user is never case-responsible and holds no sales capability.
  perform pg_temp.expect_error(format($q$select public.sales_assign_case(%L, 2, '92000000-0000-4000-a000-000000000003', gen_random_uuid())$q$,
    current_setting('staff.role.case')), '22023', 'active_responsible_required');
  perform pg_temp.expect_error($q$select public.sales_set_capability('92000000-0000-4000-a000-000000000003', 'case.view', 'all', true, gen_random_uuid())$q$,
    '22023', 'stock_only_role');
  perform pg_temp.expect_error($q$select public.sales_set_capability('92000000-0000-4000-a000-000000000003', 'catalog.manage', 'all', true, gen_random_uuid())$q$,
    '22023', 'stock_only_role');
end $$;

-- The staff user: own row only, and every Lead, walk-in and sales path denies.
select pg_temp.as_user('92000000-0000-4000-a000-000000000003');
do $$ declare v_sql text; v_lead text := current_setting('staff.role.lead'); v_project text := current_setting('staff.role.project');
begin
  if (select count(*) from public.staff) <> 1
    or not exists(select 1 from public.staff where id = '92000000-0000-4000-a000-000000000003' and role = 'staff') then
    raise exception 'Staff must read exactly its own staff row';
  end if;
  if exists(select 1 from public.leads) or exists(select 1 from public.projects)
    or exists(select 1 from public.lead_privacy_events) or exists(select 1 from public.lead_status_events) then
    raise exception 'Staff must read no Lead, Project or Lead evidence';
  end if;
  perform pg_temp.expect_error($q$update public.staff set role = 'executive' where id = '92000000-0000-4000-a000-000000000003'$q$, '42501');

  -- Walk-in RPCs (the seven that excluded only Sale, plus the Executive-only ones and the report).
  foreach v_sql in array array[
    $q$select public.walkin_create_lead_with_privacy(gen_random_uuid(), 'BAAN_KUNAPAP', '{"first_name":"X","phone":"0000000000"}', '{}',
      '92000000-0000-4000-a000-000000000003', 'walkin-live-2026-10-30.1', true, true, false)$q$,
    format($q$select public.walkin_update_lead(%L, 1, '{"first_name":"X","phone":"0000000000"}', '{}')$q$, v_lead),
    format($q$select public.walkin_record_privacy_event(%L, 1, gen_random_uuid(), 'contact')$q$, v_lead),
    format($q$select public.walkin_close_lead(%L, 1, gen_random_uuid(), 'duplicate')$q$, v_lead),
    format($q$select public.walkin_reopen_lead(%L, 2, gen_random_uuid())$q$, v_lead),
    format($q$select public.walkin_open_project(%L, 1, gen_random_uuid())$q$, v_lead),
    $q$select public.walkin_monthly_report((now() at time zone 'Asia/Bangkok')::date)$q$,
    format($q$select public.walkin_reassign_lead(%L, 1, '92000000-0000-4000-a000-000000000001')$q$, v_lead),
    format($q$select public.walkin_cancel_project(%L, 1, gen_random_uuid(), 'X')$q$, v_project)
  ] loop
    perform pg_temp.expect_error(v_sql, '42501', 'access_denied');
  end loop;

  -- Sales RPCs: the five that used to return empty rows must raise, not answer empty.
  foreach v_sql in array array[
    $q$select public.sales_bootstrap()$q$,
    $q$select public.sales_case_list(null, null, null)$q$,
    format($q$select public.sales_cases_for_lead(%L)$q$, v_lead),
    format($q$select public.sales_lead_tags(array[%L]::uuid[])$q$, v_lead),
    $q$select public.sales_work_queue()$q$,
    format($q$select public.sales_case_detail(%L)$q$, current_setting('staff.role.case')),
    format($q$select public.sales_create_case(%L, %L, null, null, gen_random_uuid())$q$, v_lead, v_project),
    format($q$select public.sales_assign_case(%L, 3, '92000000-0000-4000-a000-000000000001', gen_random_uuid())$q$, current_setting('staff.role.case')),
    $q$select public.sales_set_capability('92000000-0000-4000-a000-000000000003', 'stock.view', 'all', true, gen_random_uuid())$q$
  ] loop
    perform pg_temp.expect_error(v_sql, '42501', 'active_staff_required');
  end loop;
end $$;

-- Helpers are private: run them as the owner with the staff user's identity.
reset role;
select pg_temp.as_user('92000000-0000-4000-a000-000000000003');
do $$ begin
  if (private.stock_actor()).id <> '92000000-0000-4000-a000-000000000003' then raise exception 'stock_actor must return the staff user'; end if;
  perform pg_temp.expect_error($q$select private.sales_actor()$q$, '42501', 'active_staff_required');
  perform pg_temp.expect_error($q$select private.walkin_lock_actor()$q$, '42501', 'access_denied');
  if private.sales_allowed('case.view') or private.sales_allowed('financial.view') or private.sales_allowed('catalog.manage') then
    raise exception 'sales_allowed must be false for staff on every non-stock action';
  end if;
  if private.sales_allowed('stock.view') then raise exception 'staff has no default Stock grant'; end if;
  if exists(select 1 from private.sales_capabilities where staff_id = '92000000-0000-4000-a000-000000000003') then
    raise exception 'A staff user received a capability row';
  end if;
end $$;
select pg_temp.as_user('92000000-0000-4000-a000-000000000001');
do $$ begin
  if (private.stock_actor()).role <> 'sale' or (private.sales_actor()).role <> 'sale'
    or not private.sales_allowed('case.view', current_setting('staff.role.case')::uuid) then
    raise exception 'Sale lost a root gate';
  end if;
end $$;
select pg_temp.as_user('92000000-0000-4000-a000-000000000004');
do $$ begin
  perform pg_temp.expect_error($q$select private.stock_actor()$q$, '42501', 'active_staff_required');
  if has_function_privilege('authenticated', 'private.stock_actor()', 'EXECUTE') or has_function_privilege('anon', 'private.stock_actor()', 'EXECUTE') then
    raise exception 'stock_actor must not be executable by API roles';
  end if;
end $$;

-- An inactive staff user reads nothing, not even its own row.
set local role authenticated;
select pg_temp.as_user('92000000-0000-4000-a000-000000000004');
do $$ begin
  if exists(select 1 from public.staff) then raise exception 'Inactive staff must read no staff row'; end if;
end $$;

select 'PASS: staff role denied by every walk-in and sales path, reads only its own row, grant targets reject staff, Sale and Executive unchanged' as result;
rollback;

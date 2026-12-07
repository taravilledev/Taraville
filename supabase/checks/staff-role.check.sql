-- Disposable local PostgreSQL ONLY, after all migrations (supabase db reset on the local stack).
-- No remote execution. Fixtures and mutations roll back.
-- ADR 0080: the Stock-only role `staff` is retired. Only 'sale' (shown as Staff) and 'executive' exist; an inactive user is refused everywhere.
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
 ('92000000-0000-4000-a000-000000000003');
insert into public.staff(id, full_name, role, is_active) values
 ('92000000-0000-4000-a000-000000000001', 'Staff role Staff', 'sale', true),
 ('92000000-0000-4000-a000-000000000002', 'Staff role Executive', 'executive', true),
 ('92000000-0000-4000-a000-000000000003', 'Staff role Inactive', 'sale', false)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;

-- The role allowlist is sale/executive only.
do $$ begin
  perform pg_temp.expect_error($q$update public.staff set role = 'staff' where id = '92000000-0000-4000-a000-000000000001'$q$, '23514');
  perform pg_temp.expect_error($q$update public.staff set role = 'other' where id = '92000000-0000-4000-a000-000000000001'$q$, '23514');
  if exists(select 1 from public.staff where role = 'staff') then raise exception 'No row may keep the retired role'; end if;
  if exists(select 1 from pg_policy where polrelid = 'public.staff'::regclass and polname = 'staff_self_read') then
    raise exception 'staff_self_read must be dropped: staff_read covers it';
  end if;
end $$;

set local role authenticated;
-- Staff and Executive keep their root gates; Staff reads every staff row through staff_read (names on shared Lead details).
select pg_temp.as_user('92000000-0000-4000-a000-000000000001');
do $$ begin
  if (public.sales_bootstrap()->'actor'->>'role') <> 'sale' then raise exception 'Staff bootstrap changed'; end if;
  if not exists(select 1 from public.staff where id = '92000000-0000-4000-a000-000000000001') then raise exception 'Staff must read its own row'; end if;
  if not exists(select 1 from public.staff where id = '92000000-0000-4000-a000-000000000002') then raise exception 'Staff reads other staff rows (shared Lead details)'; end if;
end $$;
select pg_temp.as_user('92000000-0000-4000-a000-000000000002');
do $$ begin
  if (public.sales_bootstrap()->'actor'->>'role') <> 'executive' then raise exception 'Executive bootstrap changed'; end if;
end $$;

-- An inactive user is refused by every root gate and reads no staff row, not even its own.
select pg_temp.as_user('92000000-0000-4000-a000-000000000003');
do $$ declare v_sql text;
begin
  if exists(select 1 from public.staff) then raise exception 'Inactive staff must read no staff row'; end if;
  foreach v_sql in array array[
    $q$select public.sales_bootstrap()$q$,
    $q$select public.sales_case_list(null, null, null)$q$,
    $q$select public.sales_work_queue()$q$,
    $q$select public.stock_access()$q$
  ] loop
    perform pg_temp.expect_error(v_sql, '42501', 'active_staff_required');
  end loop;
  perform pg_temp.expect_error($q$select public.walkin_monthly_report((now() at time zone 'Asia/Bangkok')::date)$q$, '42501', 'access_denied');
end $$;
reset role;
do $$ begin
  if has_function_privilege('authenticated', 'private.stock_actor()', 'EXECUTE') or has_function_privilege('anon', 'private.stock_actor()', 'EXECUTE') then
    raise exception 'stock_actor must not be executable by API roles';
  end if;
end $$;

select 'PASS: role staff retired (CHECK, no self-read policy), Staff and Executive root gates unchanged, inactive user refused everywhere' as result;
rollback;

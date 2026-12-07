-- Disposable local PostgreSQL ONLY, after all migrations (supabase db reset on the local stack).
-- No remote execution. Fixtures and mutations roll back.
-- BKP Stock MVP B2: grantable Stock actions through sales_set_capability, and what a grant (or its absence) lets a user do.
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
 ('96000000-0000-4000-a000-000000000001'),
 ('96000000-0000-4000-a000-000000000002'),
 ('96000000-0000-4000-a000-000000000003'),
 ('96000000-0000-4000-a000-000000000004');
insert into public.staff(id, full_name, role, is_active) values
 ('96000000-0000-4000-a000-000000000001', 'Stock caps Sale', 'sale', true),
 ('96000000-0000-4000-a000-000000000002', 'Stock caps Executive', 'executive', true),
 ('96000000-0000-4000-a000-000000000003', 'Stock caps Staff', 'sale', true),
 ('96000000-0000-4000-a000-000000000004', 'Stock caps Executive 2', 'executive', true)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
-- ADR 0080: Staff (stored 'sale') holds every default grant. These fixtures model people with no grants: switch every action off,
-- then each case below enables only what it tests.
insert into private.sales_capabilities(staff_id, action, enabled, scope, changed_by)
select s.id, a, false, 'all', s.id from public.staff s cross join unnest(array['case.view','case.create','case.edit','financial.view','financial.prepare','financial.confirm','receipt.issue','receipt.cancel','refund.request','refund.approve','refund.pay','contract.sign','contract.amend','contract.cancel','billing.issue','acceptance.record','catalog.manage','stock.view','stock.cost_view','stock.receive','stock.issue','stock.product.maintain','stock.supplier.maintain','stock.project.maintain','website.manage']) a
where s.role = 'sale' and s.id::text like '96000000-%'
on conflict (staff_id, action) do update set enabled = false, scope = 'all';


set local role authenticated;

-- Set-capability rules: executive only, stock.* is scope all only.
select pg_temp.as_user('96000000-0000-4000-a000-000000000001');
do $$ begin
  perform pg_temp.expect_error($q$select public.sales_set_capability('96000000-0000-4000-a000-000000000003', 'stock.view', 'all', true, gen_random_uuid())$q$,
    '42501', 'executive_required');
end $$;
select pg_temp.as_user('96000000-0000-4000-a000-000000000002');
do $$ declare v_action text;
begin
  perform pg_temp.expect_error($q$select public.sales_set_capability('96000000-0000-4000-a000-000000000003', 'stock.view', 'own', true, gen_random_uuid())$q$,
    '22023', 'stock_scope_all_only');
  perform pg_temp.expect_error($q$select public.sales_set_capability('96000000-0000-4000-a000-000000000001', 'stock.issue', 'own', true, gen_random_uuid())$q$,
    '22023', 'stock_scope_all_only');
  perform pg_temp.expect_error($q$select public.sales_set_capability('96000000-0000-4000-a000-000000000003', 'stock.nope', 'all', true, gen_random_uuid())$q$,
    '23514');
  -- All seven actions are grantable (to a staff user) with scope all.
  foreach v_action in array array['stock.view','stock.cost_view','stock.receive','stock.issue','stock.product.maintain','stock.supplier.maintain','stock.project.maintain'] loop
    perform public.sales_set_capability('96000000-0000-4000-a000-000000000003', v_action, 'all', false, gen_random_uuid());
  end loop;
  -- Sales actions still work for a sale user, and own scope is still allowed for them.
  perform public.sales_set_capability('96000000-0000-4000-a000-000000000001', 'case.view', 'own', true, gen_random_uuid());
  perform public.sales_set_capability('96000000-0000-4000-a000-000000000001', 'stock.view', 'all', true, gen_random_uuid());
end $$;

-- The CHECK itself, for a caller that bypasses the RPC.
reset role;
do $$ begin
  perform pg_temp.expect_error($q$insert into private.sales_capabilities(staff_id, action, enabled, scope, changed_by)
    values ('96000000-0000-4000-a000-000000000003', 'stock.view', true, 'own', '96000000-0000-4000-a000-000000000002')$q$, '23514');
end $$;
set local role authenticated;

reset role;
do $$ begin
  if (select count(*) from private.sales_capabilities where staff_id = '96000000-0000-4000-a000-000000000003' and action like 'stock.%') <> 7 then
    raise exception 'All seven Stock actions must be grantable';
  end if;
end $$;
set local role authenticated;

-- Staff with every row disabled: denied. (The rows exist but enabled = false.)
select pg_temp.as_user('96000000-0000-4000-a000-000000000003');
do $$ begin
  perform pg_temp.expect_error($q$select public.stock_project_options(null, false)$q$, '42501', 'sales_permission_denied');
  perform pg_temp.expect_error($q$select public.stock_register_project('Caps site', null, gen_random_uuid())$q$, '42501', 'sales_permission_denied');
end $$;

-- stock.view alone reads options but cannot register.
select pg_temp.as_user('96000000-0000-4000-a000-000000000002');
select public.sales_set_capability('96000000-0000-4000-a000-000000000003', 'stock.view', 'all', true, gen_random_uuid());
select pg_temp.as_user('96000000-0000-4000-a000-000000000003');
do $$ begin
  perform public.stock_project_options(null, false);
  perform pg_temp.expect_error($q$select public.stock_register_project('Caps site', null, gen_random_uuid())$q$, '42501', 'sales_permission_denied');
end $$;

-- stock.project.maintain alone (no stock.view) cannot register or read: "Implies" is enforced by the RPC.
select pg_temp.as_user('96000000-0000-4000-a000-000000000002');
select public.sales_set_capability('96000000-0000-4000-a000-000000000003', 'stock.view', 'all', false, gen_random_uuid());
select public.sales_set_capability('96000000-0000-4000-a000-000000000003', 'stock.project.maintain', 'all', true, gen_random_uuid());
select pg_temp.as_user('96000000-0000-4000-a000-000000000003');
do $$ begin
  perform pg_temp.expect_error($q$select public.stock_register_project('Caps site', null, gen_random_uuid())$q$, '42501', 'sales_permission_denied');
end $$;

-- Both rows enabled: the staff user can read options and register.
select pg_temp.as_user('96000000-0000-4000-a000-000000000002');
select public.sales_set_capability('96000000-0000-4000-a000-000000000003', 'stock.view', 'all', true, gen_random_uuid());
select pg_temp.as_user('96000000-0000-4000-a000-000000000003');
do $$ declare v_r jsonb;
begin
  v_r := public.stock_register_project('Caps site', null, gen_random_uuid());
  if v_r is null then raise exception 'Granted Staff must register a Project'; end if;
  if jsonb_array_length(public.stock_project_options('caps site', false)) <> 1 then raise exception 'Granted Staff must see the registered Project'; end if;
end $$;

-- Revoking (disabling) the row takes the ability away again; deleting the row returns the person to the Staff default (allowed, ADR 0080).
select pg_temp.as_user('96000000-0000-4000-a000-000000000002');
select public.sales_set_capability('96000000-0000-4000-a000-000000000003', 'stock.project.maintain', 'all', false, gen_random_uuid());
select pg_temp.as_user('96000000-0000-4000-a000-000000000003');
do $$ begin
  perform pg_temp.expect_error($q$select public.stock_register_project('Caps site 2', null, gen_random_uuid())$q$, '42501', 'sales_permission_denied');
end $$;
reset role;
delete from private.sales_capabilities where staff_id = '96000000-0000-4000-a000-000000000003' and action in ('stock.view', 'stock.project.maintain');
set local role authenticated;
select pg_temp.as_user('96000000-0000-4000-a000-000000000003');
do $$ begin
  perform public.stock_project_options(null, false);
  perform public.stock_register_project('Caps site 3', null, gen_random_uuid());
end $$;

-- An Executive defaults to allowed; a disabled row overrides that default.
select pg_temp.as_user('96000000-0000-4000-a000-000000000004');
do $$ begin
  perform public.stock_register_project('Caps exec site', null, gen_random_uuid());
  perform public.sales_set_capability('96000000-0000-4000-a000-000000000004', 'stock.project.maintain', 'all', false, gen_random_uuid());
  perform pg_temp.expect_error($q$select public.stock_register_project('Caps exec site 2', null, gen_random_uuid())$q$, '42501', 'sales_permission_denied');
  perform public.stock_project_options(null, false);
end $$;

-- A sale user with an enabled stock.view row reads options; without a stock.project.maintain row it cannot register.
select pg_temp.as_user('96000000-0000-4000-a000-000000000001');
do $$ begin
  perform public.stock_project_options(null, false);
  perform pg_temp.expect_error($q$select public.stock_register_project('Caps sale site', null, gen_random_uuid())$q$, '42501', 'sales_permission_denied');
end $$;

select 'PASS: Stock capabilities grantable with scope all only; a disabled row stops Staff and Executive (Implies enforced); a deleted row returns to the default; non-executives cannot grant' as result;
rollback;

-- Disposable local PostgreSQL ONLY, after all migrations (supabase db reset on the local stack).
-- No remote execution. Fixtures and mutations roll back.
-- BKP Stock MVP B14: stock_access returns the caller's own Stock grants, the same answers the write RPCs act on.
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
 ('97000000-0000-4000-a000-000000000001'),
 ('97000000-0000-4000-a000-000000000002'),
 ('97000000-0000-4000-a000-000000000003'),
 ('97000000-0000-4000-a000-000000000004'),
 ('97000000-0000-4000-a000-000000000005');
insert into public.staff(id, full_name, role, is_active) values
 ('97000000-0000-4000-a000-000000000001', 'Stock access Sale', 'sale', true),
 ('97000000-0000-4000-a000-000000000002', 'Stock access Executive', 'executive', true),
 ('97000000-0000-4000-a000-000000000003', 'Stock access Staff', 'sale', true),
 ('97000000-0000-4000-a000-000000000004', 'Stock access Inactive', 'sale', false),
 ('97000000-0000-4000-a000-000000000005', 'Stock access Executive 2', 'executive', true)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
-- ADR 0080: Staff (stored 'sale') holds every default grant. These fixtures model people with no grants: switch every action off,
-- then each case below enables only what it tests.
insert into private.sales_capabilities(staff_id, action, enabled, scope, changed_by)
select s.id, a, false, 'all', s.id from public.staff s cross join unnest(array['case.view','case.create','case.edit','financial.view','financial.prepare','financial.confirm','receipt.issue','receipt.cancel','refund.request','refund.approve','refund.pay','contract.sign','contract.amend','contract.cancel','billing.issue','acceptance.record','catalog.manage','stock.view','stock.cost_view','stock.receive','stock.issue','stock.product.maintain','stock.supplier.maintain','stock.project.maintain','website.manage']) a
where s.role = 'sale' and s.id::text like '97000000-%'
on conflict (staff_id, action) do update set enabled = false, scope = 'all';


set local role authenticated;

-- No grants yet: the sale and staff users hold nothing, the Executive holds everything.
select pg_temp.as_user('97000000-0000-4000-a000-000000000001');
do $$ begin
  if public.stock_access() <> jsonb_build_object('view', false, 'cost_view', false, 'receive', false, 'issue', false,
    'product_maintain', false, 'supplier_maintain', false, 'project_maintain', false, 'is_executive', false) then
    raise exception 'A sale user without grants must hold none: %', public.stock_access();
  end if;
end $$;
select pg_temp.as_user('97000000-0000-4000-a000-000000000003');
do $$ begin
  if public.stock_access() <> jsonb_build_object('view', false, 'cost_view', false, 'receive', false, 'issue', false,
    'product_maintain', false, 'supplier_maintain', false, 'project_maintain', false, 'is_executive', false) then
    raise exception 'A staff user without grants must hold none: %', public.stock_access();
  end if;
end $$;
select pg_temp.as_user('97000000-0000-4000-a000-000000000002');
do $$ begin
  if public.stock_access() <> jsonb_build_object('view', true, 'cost_view', true, 'receive', true, 'issue', true,
    'product_maintain', true, 'supplier_maintain', true, 'project_maintain', true, 'is_executive', true) then
    raise exception 'An Executive must hold every grant: %', public.stock_access();
  end if;
end $$;

-- Grants follow the capability rows, one action at a time; a row that switches an Executive grant off is honoured.
do $$ begin
  perform public.sales_set_capability('97000000-0000-4000-a000-000000000003', 'stock.view', 'all', true, gen_random_uuid());
  perform public.sales_set_capability('97000000-0000-4000-a000-000000000003', 'stock.product.maintain', 'all', true, gen_random_uuid());
  perform public.sales_set_capability('97000000-0000-4000-a000-000000000001', 'stock.view', 'all', true, gen_random_uuid());
  perform public.sales_set_capability('97000000-0000-4000-a000-000000000005', 'stock.supplier.maintain', 'all', false, gen_random_uuid());
end $$;
select pg_temp.as_user('97000000-0000-4000-a000-000000000003');
do $$ begin
  if public.stock_access() <> jsonb_build_object('view', true, 'cost_view', false, 'receive', false, 'issue', false,
    'product_maintain', true, 'supplier_maintain', false, 'project_maintain', false, 'is_executive', false) then
    raise exception 'A staff user must hold exactly the granted actions: %', public.stock_access();
  end if;
end $$;
select pg_temp.as_user('97000000-0000-4000-a000-000000000001');
do $$ begin
  if not (public.stock_access() ->> 'view')::boolean or (public.stock_access() ->> 'product_maintain')::boolean
    or (public.stock_access() ->> 'is_executive')::boolean then
    raise exception 'A sale user with only stock.view must see view alone: %', public.stock_access();
  end if;
end $$;
select pg_temp.as_user('97000000-0000-4000-a000-000000000005');
do $$ begin
  if (public.stock_access() ->> 'supplier_maintain')::boolean or not (public.stock_access() ->> 'product_maintain')::boolean
    or not (public.stock_access() ->> 'is_executive')::boolean then
    raise exception 'An Executive with one grant switched off must lose only that one: %', public.stock_access();
  end if;
end $$;

-- The flags agree with the RPCs they hide forms for: a user without product_maintain is refused on the write.
select pg_temp.as_user('97000000-0000-4000-a000-000000000001');
do $$ begin
  perform pg_temp.expect_error($q$select public.stock_save_product(null, 'Access probe', gen_random_uuid(), 0, true, null, gen_random_uuid())$q$,
    '42501', 'sales_permission_denied');
end $$;

-- An inactive or unknown caller is refused, and so is a caller with no session.
select pg_temp.as_user('97000000-0000-4000-a000-000000000004');
do $$ begin
  perform pg_temp.expect_error($q$select public.stock_access()$q$, '42501', 'active_staff_required');
end $$;
select pg_temp.as_user('97000000-0000-4000-a000-0000000000ff');
do $$ begin
  perform pg_temp.expect_error($q$select public.stock_access()$q$, '42501', 'active_staff_required');
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', true);
set local role anon;
do $$ begin
  perform pg_temp.expect_error($q$select public.stock_access()$q$, '42501');
end $$;
reset role;

select 'PASS: stock_access: none without grants, every grant for an Executive, exact per-action flags for sale and staff, an Executive grant row switched off is honoured, flags match the write refusal, inactive, unknown and anon callers refused' as result;
rollback;

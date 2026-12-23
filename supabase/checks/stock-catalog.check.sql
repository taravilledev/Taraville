-- Disposable local PostgreSQL ONLY, after all migrations (supabase db reset on the local stack).
-- No remote execution. Fixtures and mutations roll back.
-- BKP Stock MVP B4: master data (units, expense categories, products, suppliers) and stock_catalog.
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

-- 1 Sale, 2 Executive, 3 Staff (no grant), 4 Staff inactive, 5 Staff with product grant only, 6 Staff with supplier grant only.
insert into auth.users(id) values
 ('97000000-0000-4000-a000-000000000001'), ('97000000-0000-4000-a000-000000000002'), ('97000000-0000-4000-a000-000000000003'),
 ('97000000-0000-4000-a000-000000000004'), ('97000000-0000-4000-a000-000000000005'), ('97000000-0000-4000-a000-000000000006');
insert into public.staff(id, full_name, role, is_active) values
 ('97000000-0000-4000-a000-000000000001', 'Stock catalog Sale', 'sale', true),
 ('97000000-0000-4000-a000-000000000002', 'Stock catalog Executive', 'executive', true),
 ('97000000-0000-4000-a000-000000000003', 'Stock catalog Staff (no grant)', 'sale', true),
 ('97000000-0000-4000-a000-000000000004', 'Stock catalog Staff inactive', 'sale', false),
 ('97000000-0000-4000-a000-000000000005', 'Stock catalog Staff product', 'sale', true),
 ('97000000-0000-4000-a000-000000000006', 'Stock catalog Staff supplier', 'sale', true)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
-- ADR 0080: Staff (stored 'sale') holds every default grant. These fixtures model people with no grants: switch every action off,
-- then each case below enables only what it tests.
insert into private.sales_capabilities(staff_id, action, enabled, scope, changed_by)
select s.id, a, false, 'all', s.id from public.staff s cross join unnest(array['case.view','case.create','case.edit','financial.view','financial.prepare','financial.confirm','receipt.issue','receipt.cancel','refund.request','refund.approve','refund.pay','contract.sign','contract.amend','contract.cancel','billing.issue','acceptance.record','catalog.manage','stock.view','stock.cost_view','stock.receive','stock.issue','stock.product.maintain','stock.supplier.maintain','stock.project.maintain','website.manage']) a
where s.role = 'sale' and s.id::text like '97000000-%'
on conflict (staff_id, action) do update set enabled = false, scope = 'all';


-- Seed, table shape and privileges.
do $$ declare v_sig text;
begin
  if (select count(*) from private.stock_expense_categories where label = 'ค่าขนส่ง' and is_active and created_by is null) <> 1 then
    raise exception 'Expense categories must be seeded with exactly one active ค่าขนส่ง';
  end if;
  foreach v_sig in array array['stock_save_unit(uuid,text,boolean,uuid)', 'stock_save_expense_category(uuid,text,boolean,uuid,text,text)',
    'stock_save_product(uuid,text,uuid,integer,boolean,bigint,uuid)', 'stock_save_supplier(uuid,text,text,text,text,text,boolean,bigint,uuid)',
    'stock_catalog()'] loop
    if has_function_privilege('anon', 'public.' || v_sig, 'EXECUTE') or has_function_privilege('public', 'public.' || v_sig, 'EXECUTE')
      or has_function_privilege('anon', 'private.' || v_sig, 'EXECUTE') or has_function_privilege('public', 'private.' || v_sig, 'EXECUTE') then
      raise exception '% must not be executable by anon or public', v_sig;
    end if;
    if not has_function_privilege('authenticated', 'public.' || v_sig, 'EXECUTE') or not has_function_privilege('authenticated', 'private.' || v_sig, 'EXECUTE') then
      raise exception '% must be executable by authenticated', v_sig;
    end if;
  end loop;
  if has_table_privilege('authenticated', 'private.stock_units', 'SELECT') or has_table_privilege('anon', 'private.stock_units', 'SELECT')
    or has_table_privilege('authenticated', 'private.stock_expense_categories', 'SELECT')
    or has_table_privilege('authenticated', 'private.stock_products', 'SELECT') or has_table_privilege('authenticated', 'private.stock_products', 'INSERT')
    or has_table_privilege('authenticated', 'private.stock_suppliers', 'SELECT') or has_table_privilege('authenticated', 'private.stock_suppliers', 'INSERT') then
    raise exception 'API roles must not touch the catalog tables';
  end if;
  -- the CHECK itself, for a caller that bypasses the RPC
  insert into private.stock_units (id, label) values ('97200000-0000-4000-a000-000000000001', 'fixture unit');
  perform pg_temp.expect_error($q$insert into private.stock_products(name, unit_id, qty_decimals, created_by)
    values ('x', '97200000-0000-4000-a000-000000000001', 4, '97000000-0000-4000-a000-000000000002')$q$, '23514');
end $$;

-- Grants for the staff fixtures (Executive acts as the granter).
set local role authenticated;
select pg_temp.as_user('97000000-0000-4000-a000-000000000002');
select public.sales_set_capability('97000000-0000-4000-a000-000000000005', 'stock.view', 'all', true, gen_random_uuid());
select public.sales_set_capability('97000000-0000-4000-a000-000000000005', 'stock.product.maintain', 'all', true, gen_random_uuid());
select public.sales_set_capability('97000000-0000-4000-a000-000000000006', 'stock.view', 'all', true, gen_random_uuid());
select public.sales_set_capability('97000000-0000-4000-a000-000000000006', 'stock.supplier.maintain', 'all', true, gen_random_uuid());
select public.sales_set_capability('97000000-0000-4000-a000-000000000003', 'stock.view', 'all', false, gen_random_uuid());

-- Executive: units and expense categories. Replay, request conflict, validation, deactivate/reactivate.
do $$ declare v_req uuid := '97100000-0000-4000-a000-000000000001'; v_r jsonb; v_id uuid; v_c jsonb; v_row jsonb;
  v_sfx text := ' ' || substr(gen_random_uuid()::text, 1, 8); -- per-run suffix: labels cannot collide with rows left by earlier runs
  v_lbl text := 'ถุง' || v_sfx; v_big text := 'ถุงใหญ่' || v_sfx;
begin
  v_r := public.stock_save_unit(null, '  ' || v_lbl || '  ', true, v_req);
  v_id := (v_r->>'id')::uuid;
  perform set_config('sc.unit', v_id::text, true);
  if public.stock_save_unit(null, '  ' || v_lbl || '  ', true, v_req) is distinct from v_r then raise exception 'Unit replay must return the same result'; end if;
  perform pg_temp.expect_error(format($q$select public.stock_save_unit(null, 'อื่น', true, %L)$q$, v_req), '22023', 'request_conflict');
  -- labels are unique, ignoring case and surrounding spaces
  perform pg_temp.expect_error(format($q$select public.stock_save_unit(null, %L, true, gen_random_uuid())$q$, upper(v_lbl) || ' '), '23505', 'duplicate_unit_label');
  perform pg_temp.expect_error($q$select public.stock_save_expense_category(null, ' ค่าขนส่ง', true, gen_random_uuid())$q$, '23505', 'duplicate_expense_category');
  perform pg_temp.expect_error($q$select public.stock_save_unit(null, '   ', true, gen_random_uuid())$q$, '22023', 'invalid_unit_label');
  perform pg_temp.expect_error($q$select public.stock_save_unit(null, null, true, gen_random_uuid())$q$, '22023', 'invalid_unit_label');
  perform pg_temp.expect_error(format($q$select public.stock_save_unit(null, %L, true, gen_random_uuid())$q$, repeat('x', 51)), '22023', 'invalid_unit_label');
  perform pg_temp.expect_error($q$select public.stock_save_unit(null, 'x', null, gen_random_uuid())$q$, '22023', 'invalid_unit_label');
  perform pg_temp.expect_error($q$select public.stock_save_unit(null, 'x', true, null)$q$, '22023', 'request_id_required');
  perform pg_temp.expect_error($q$select public.stock_save_unit(gen_random_uuid(), 'x', true, gen_random_uuid())$q$, '42501', 'catalog_item_unavailable');
  perform public.stock_save_unit(v_id, v_big, true, gen_random_uuid());
  perform public.stock_save_unit(null, 'ก้อน' || v_sfx, true, gen_random_uuid());
  v_c := public.stock_catalog();
  v_row := (select u from jsonb_array_elements(v_c->'units') u where (u->>'id')::uuid = v_id);
  if v_row->>'label' <> v_big or (v_row->>'is_active')::boolean is not true then raise exception 'Unit rename not applied: %', v_row; end if;
  perform public.stock_save_unit(v_id, v_big, false, gen_random_uuid());
  v_row := (select u from jsonb_array_elements(public.stock_catalog()->'units') u where (u->>'id')::uuid = v_id);
  if (v_row->>'is_active')::boolean is not false then raise exception 'Unit must deactivate and still be listed: %', v_row; end if;
  perform public.stock_save_unit(v_id, v_big, true, gen_random_uuid());

  -- expense categories: the seed is listed, a new one is added, deactivated and reactivated
  if not exists (select 1 from jsonb_array_elements(public.stock_catalog()->'expense_categories') c where c->>'label' = 'ค่าขนส่ง' and (c->>'is_active')::boolean) then
    raise exception 'The seeded ค่าขนส่ง must be in the catalog';
  end if;
  v_r := public.stock_save_expense_category(null, ' ค่าเช่าเครื่องมือ ', true, '97100000-0000-4000-a000-000000000002');
  if public.stock_save_expense_category(null, ' ค่าเช่าเครื่องมือ ', true, '97100000-0000-4000-a000-000000000002') is distinct from v_r then raise exception 'Category replay must return the same result'; end if;
  perform pg_temp.expect_error($q$select public.stock_save_expense_category(null, 'อื่น', true, '97100000-0000-4000-a000-000000000002')$q$, '22023', 'request_conflict');
  perform pg_temp.expect_error($q$select public.stock_save_expense_category(null, '  ', true, gen_random_uuid())$q$, '22023', 'invalid_expense_category');
  perform pg_temp.expect_error(format($q$select public.stock_save_expense_category(null, %L, true, gen_random_uuid())$q$, repeat('x', 101)), '22023', 'invalid_expense_category');
  perform pg_temp.expect_error($q$select public.stock_save_expense_category(gen_random_uuid(), 'x', true, gen_random_uuid())$q$, '42501', 'catalog_item_unavailable');
  perform public.stock_save_expense_category((v_r->>'id')::uuid, 'ค่าเช่าเครื่องมือ', false, gen_random_uuid());
  if (select (c->>'is_active')::boolean from jsonb_array_elements(public.stock_catalog()->'expense_categories') c where (c->>'id')::uuid = (v_r->>'id')::uuid) is not false then
    raise exception 'Category must deactivate and still be listed';
  end if;
  perform public.stock_save_expense_category((v_r->>'id')::uuid, 'ค่าเช่าเครื่องมือ', true, gen_random_uuid());
end $$;

-- Executive-only: Sale, staff with every grant, and staff with none are refused; the unit exists for the later steps.
select pg_temp.as_user('97000000-0000-4000-a000-000000000002');
select public.sales_set_capability('97000000-0000-4000-a000-000000000005', 'stock.receive', 'all', true, gen_random_uuid());
select pg_temp.as_user('97000000-0000-4000-a000-000000000001');
do $$ begin
  perform pg_temp.expect_error($q$select public.stock_save_unit(null, 'x', true, gen_random_uuid())$q$, '42501', 'executive_required');
  perform pg_temp.expect_error($q$select public.stock_save_expense_category(null, 'x', true, gen_random_uuid())$q$, '42501', 'executive_required');
end $$;
select pg_temp.as_user('97000000-0000-4000-a000-000000000005');
do $$ begin
  perform pg_temp.expect_error($q$select public.stock_save_unit(null, 'x', true, gen_random_uuid())$q$, '42501', 'executive_required');
  perform pg_temp.expect_error($q$select public.stock_save_expense_category(null, 'x', true, gen_random_uuid())$q$, '42501', 'executive_required');
end $$;
select pg_temp.as_user('97000000-0000-4000-a000-000000000003');
do $$ begin
  perform pg_temp.expect_error($q$select public.stock_save_unit(null, 'x', true, gen_random_uuid())$q$, '42501', 'executive_required');
end $$;

-- Denial for products and suppliers: Sale, Staff without a grant (row disabled), inactive Staff, the wrong grant, anon.
select pg_temp.as_user('97000000-0000-4000-a000-000000000001');
do $$ declare v_sql text;
begin
  foreach v_sql in array array[
    $q$select public.stock_catalog()$q$,
    format($q$select public.stock_save_product(null, 'P', %L, 0, true, null, gen_random_uuid())$q$, current_setting('sc.unit')),
    $q$select public.stock_save_supplier(null, 'S', null, null, null, null, true, null, gen_random_uuid())$q$
  ] loop
    perform pg_temp.expect_error(v_sql, '42501', 'sales_permission_denied');
  end loop;
end $$;
select pg_temp.as_user('97000000-0000-4000-a000-000000000003');
do $$ declare v_sql text;
begin
  foreach v_sql in array array[
    $q$select public.stock_catalog()$q$,
    format($q$select public.stock_save_product(null, 'P', %L, 0, true, null, gen_random_uuid())$q$, current_setting('sc.unit')),
    $q$select public.stock_save_supplier(null, 'S', null, null, null, null, true, null, gen_random_uuid())$q$
  ] loop
    perform pg_temp.expect_error(v_sql, '42501', 'sales_permission_denied');
  end loop;
end $$;
select pg_temp.as_user('97000000-0000-4000-a000-000000000004');
do $$ begin
  perform pg_temp.expect_error($q$select public.stock_catalog()$q$, '42501', 'active_staff_required');
  perform pg_temp.expect_error($q$select public.stock_save_unit(null, 'x', true, gen_random_uuid())$q$, '42501', 'active_staff_required');
  perform pg_temp.expect_error($q$select public.stock_save_supplier(null, 'S', null, null, null, null, true, null, gen_random_uuid())$q$, '42501', 'active_staff_required');
end $$;
-- Product grant alone does not reach suppliers, and the supplier grant alone does not reach products.
select pg_temp.as_user('97000000-0000-4000-a000-000000000005');
do $$ begin
  perform pg_temp.expect_error($q$select public.stock_save_supplier(null, 'S', null, null, null, null, true, null, gen_random_uuid())$q$, '42501', 'sales_permission_denied');
end $$;
select pg_temp.as_user('97000000-0000-4000-a000-000000000006');
do $$ begin
  perform pg_temp.expect_error(format($q$select public.stock_save_product(null, 'P', %L, 0, true, null, gen_random_uuid())$q$, current_setting('sc.unit')), '42501', 'sales_permission_denied');
end $$;
set local role anon;
do $$ begin
  perform pg_temp.expect_error($q$select public.stock_catalog()$q$, '42501');
  perform pg_temp.expect_error($q$select public.stock_save_unit(null, 'x', true, gen_random_uuid())$q$, '42501');
  perform pg_temp.expect_error($q$select public.stock_save_product(null, 'P', gen_random_uuid(), 0, true, null, gen_random_uuid())$q$, '42501');
end $$;
set local role authenticated;

-- stock.product.maintain without stock.view is refused (Implies is enforced); with it the staff user maintains products.
select pg_temp.as_user('97000000-0000-4000-a000-000000000002');
select public.sales_set_capability('97000000-0000-4000-a000-000000000005', 'stock.view', 'all', false, gen_random_uuid());
select pg_temp.as_user('97000000-0000-4000-a000-000000000005');
do $$ begin
  perform pg_temp.expect_error(format($q$select public.stock_save_product(null, 'P', %L, 0, true, null, gen_random_uuid())$q$, current_setting('sc.unit')), '42501', 'sales_permission_denied');
end $$;
select pg_temp.as_user('97000000-0000-4000-a000-000000000002');
select public.sales_set_capability('97000000-0000-4000-a000-000000000005', 'stock.view', 'all', true, gen_random_uuid());

-- Two more units, made by the Executive: one active spare and one already deactivated.
select pg_temp.as_user('97000000-0000-4000-a000-000000000002');
do $$ begin
  perform set_config('sc.unit_spare', (public.stock_save_unit(null, 'ลัง', true, gen_random_uuid())->>'id'), true);
  perform set_config('sc.unit_off', (public.stock_save_unit(null, 'หน่วยเก่า', false, gen_random_uuid())->>'id'), true);
end $$;

-- Products as the granted staff user: create, replay, conflict, version, validation, qty_decimals bounds, unit rules.
select pg_temp.as_user('97000000-0000-4000-a000-000000000005');
do $$ declare v_unit uuid := current_setting('sc.unit')::uuid; v_req uuid := '97100000-0000-4000-a000-000000000010';
  v_r jsonb; v_id uuid; v_old uuid; v_new uuid; v_row jsonb;
begin
  v_r := public.stock_save_product(null, '  ปูนซีเมนต์  ', v_unit, 0, true, null, v_req);
  v_id := (v_r->>'id')::uuid;
  perform set_config('sc.product', v_id::text, true);
  if (v_r->>'version')::int <> 1 then raise exception 'New Product must start at version 1: %', v_r; end if;
  if public.stock_save_product(null, '  ปูนซีเมนต์  ', v_unit, 0, true, null, v_req) is distinct from v_r then raise exception 'Product replay must return the same result'; end if;
  if (select count(*) from jsonb_array_elements(public.stock_catalog()->'products') p where p->>'name' = 'ปูนซีเมนต์') <> 1 then raise exception 'Replay created a second Product'; end if;
  perform pg_temp.expect_error(format($q$select public.stock_save_product(null, 'ต่าง', %L, 0, true, null, %L)$q$, v_unit, v_req), '22023', 'request_conflict');
  perform pg_temp.expect_error(format($q$select public.stock_save_product(null, '  ', %L, 0, true, null, gen_random_uuid())$q$, v_unit), '22023', 'invalid_product');
  perform pg_temp.expect_error(format($q$select public.stock_save_product(null, null, %L, 0, true, null, gen_random_uuid())$q$, v_unit), '22023', 'invalid_product');
  perform pg_temp.expect_error(format($q$select public.stock_save_product(null, %L, %L, 0, true, null, gen_random_uuid())$q$, repeat('x', 201), v_unit), '22023', 'invalid_product');
  perform pg_temp.expect_error(format($q$select public.stock_save_product(null, 'P', %L, 0, null, null, gen_random_uuid())$q$, v_unit), '22023', 'invalid_product');
  perform pg_temp.expect_error(format($q$select public.stock_save_product(null, 'P', %L, -1, true, null, gen_random_uuid())$q$, v_unit), '22023', 'invalid_qty_decimals');
  perform pg_temp.expect_error(format($q$select public.stock_save_product(null, 'P', %L, 4, true, null, gen_random_uuid())$q$, v_unit), '22023', 'invalid_qty_decimals');
  perform pg_temp.expect_error(format($q$select public.stock_save_product(null, 'P', %L, null, true, null, gen_random_uuid())$q$, v_unit), '22023', 'invalid_qty_decimals');
  perform pg_temp.expect_error($q$select public.stock_save_product(null, 'P', gen_random_uuid(), 0, true, null, gen_random_uuid())$q$, '22023', 'invalid_product_unit');
  perform pg_temp.expect_error($q$select public.stock_save_product(null, 'P', null, 0, true, null, gen_random_uuid())$q$, '22023', 'invalid_product_unit');
  perform pg_temp.expect_error(format($q$select public.stock_save_product(null, 'P', %L, 0, true, null, null)$q$, v_unit), '22023', 'request_id_required');
  perform pg_temp.expect_error(format($q$select public.stock_save_product(%L, 'P', %L, 0, true, 1, gen_random_uuid())$q$, gen_random_uuid(), v_unit), '42501', 'catalog_item_unavailable');
  -- both ends of the precision range are accepted
  perform public.stock_save_product(null, 'ทรายหยาบ', v_unit, 3, true, null, gen_random_uuid());
  -- update: version, bump, replay, stale
  perform pg_temp.expect_error(format($q$select public.stock_save_product(%L, 'ใหม่', %L, 0, true, 9, gen_random_uuid())$q$, v_id, v_unit), 'PT409', 'stale_product');
  perform pg_temp.expect_error(format($q$select public.stock_save_product(%L, 'ใหม่', %L, 0, true, null, gen_random_uuid())$q$, v_id, v_unit), 'PT409', 'stale_product');
  v_r := public.stock_save_product(v_id, 'ปูนซีเมนต์ถุง', v_unit, 2, true, 1, '97100000-0000-4000-a000-000000000011');
  if (v_r->>'version')::int <> 2 then raise exception 'Update must bump the version: %', v_r; end if;
  if public.stock_save_product(v_id, 'ปูนซีเมนต์ถุง', v_unit, 2, true, 1, '97100000-0000-4000-a000-000000000011') is distinct from v_r then raise exception 'Update replay must return the same result'; end if;
  perform pg_temp.expect_error(format($q$select public.stock_save_product(%L, 'ปูนซีเมนต์ถุง', %L, 2, true, 1, gen_random_uuid())$q$, v_id, v_unit), 'PT409', 'stale_product');
  v_row := (select p from jsonb_array_elements(public.stock_catalog()->'products') p where (p->>'id')::uuid = v_id);
  if v_row->>'name' <> 'ปูนซีเมนต์ถุง' or (v_row->>'qty_decimals')::int <> 2 or (v_row->>'version')::int <> 2 then raise exception 'Product update not applied: %', v_row; end if;
  -- unit change: an active unit is fine; an inactive unit is refused for a change but kept when unchanged
  v_new := current_setting('sc.unit_spare')::uuid;
  v_r := public.stock_save_product(v_id, 'ปูนซีเมนต์ถุง', v_new, 2, true, 2, gen_random_uuid());
  v_old := current_setting('sc.unit_off')::uuid;
  perform pg_temp.expect_error(format($q$select public.stock_save_product(null, 'P', %L, 0, true, null, gen_random_uuid())$q$, v_old), '22023', 'invalid_product_unit');
  perform pg_temp.expect_error(format($q$select public.stock_save_product(%L, 'ปูนซีเมนต์ถุง', %L, 2, true, 3, gen_random_uuid())$q$, v_id, v_old), '22023', 'invalid_product_unit');
  perform set_config('sc.unit_new', v_new::text, true);
end $$;
-- A Product keeps a unit that was deactivated after the fact; deactivate and reactivate the Product.
select pg_temp.as_user('97000000-0000-4000-a000-000000000002');
do $$ begin
  perform public.stock_save_unit(current_setting('sc.unit_new')::uuid, 'ลัง', false, gen_random_uuid());
end $$;
select pg_temp.as_user('97000000-0000-4000-a000-000000000005');
do $$ declare v_id uuid := current_setting('sc.product')::uuid; v_r jsonb; v_row jsonb;
begin
  v_r := public.stock_save_product(v_id, 'ปูนซีเมนต์ถุง', current_setting('sc.unit_new')::uuid, 2, false, 3, gen_random_uuid());
  v_row := (select p from jsonb_array_elements(public.stock_catalog()->'products') p where (p->>'id')::uuid = v_id);
  if (v_row->>'is_active')::boolean is not false then raise exception 'Product must deactivate and still be listed: %', v_row; end if;
  v_r := public.stock_save_product(v_id, 'ปูนซีเมนต์ถุง', current_setting('sc.unit_new')::uuid, 2, true, (v_r->>'version')::bigint, gen_random_uuid());
  v_row := (select p from jsonb_array_elements(public.stock_catalog()->'products') p where (p->>'id')::uuid = v_id);
  if (v_row->>'is_active')::boolean is not true or (v_row->>'version')::int <> 5 then raise exception 'Product must reactivate with the unit kept: %', v_row; end if;
end $$;

-- Suppliers as the granted staff user.
select pg_temp.as_user('97000000-0000-4000-a000-000000000006');
do $$ declare v_req uuid := '97100000-0000-4000-a000-000000000020'; v_r jsonb; v_id uuid; v_row jsonb;
begin
  v_r := public.stock_save_supplier(null, '  ร้านวัสดุ  ', ' 0105500000000 ', 'คุณเอ', '081-000-0000', 'กรุงเทพ', true, null, v_req);
  v_id := (v_r->>'id')::uuid;
  perform set_config('sc.supplier', v_id::text, true);
  if (v_r->>'version')::int <> 1 then raise exception 'New supplier must start at version 1: %', v_r; end if;
  if public.stock_save_supplier(null, '  ร้านวัสดุ  ', ' 0105500000000 ', 'คุณเอ', '081-000-0000', 'กรุงเทพ', true, null, v_req) is distinct from v_r then raise exception 'Supplier replay must return the same result'; end if;
  perform pg_temp.expect_error(format($q$select public.stock_save_supplier(null, 'อื่น', null, null, null, null, true, null, %L)$q$, v_req), '22023', 'request_conflict');
  perform pg_temp.expect_error($q$select public.stock_save_supplier(null, '  ', null, null, null, null, true, null, gen_random_uuid())$q$, '22023', 'invalid_supplier');
  perform pg_temp.expect_error(format($q$select public.stock_save_supplier(null, %L, null, null, null, null, true, null, gen_random_uuid())$q$, repeat('x', 201)), '22023', 'invalid_supplier');
  perform pg_temp.expect_error(format($q$select public.stock_save_supplier(null, 'S', %L, null, null, null, true, null, gen_random_uuid())$q$, repeat('1', 31)), '22023', 'invalid_supplier');
  perform pg_temp.expect_error(format($q$select public.stock_save_supplier(null, 'S', null, %L, null, null, true, null, gen_random_uuid())$q$, repeat('x', 201)), '22023', 'invalid_supplier');
  perform pg_temp.expect_error(format($q$select public.stock_save_supplier(null, 'S', null, null, %L, null, true, null, gen_random_uuid())$q$, repeat('0', 51)), '22023', 'invalid_supplier');
  perform pg_temp.expect_error(format($q$select public.stock_save_supplier(null, 'S', null, null, null, %L, true, null, gen_random_uuid())$q$, repeat('x', 501)), '22023', 'invalid_supplier');
  perform pg_temp.expect_error($q$select public.stock_save_supplier(null, 'S', null, null, null, null, null, null, gen_random_uuid())$q$, '22023', 'invalid_supplier');
  perform pg_temp.expect_error($q$select public.stock_save_supplier(null, 'S', null, null, null, null, true, null, null)$q$, '22023', 'request_id_required');
  perform pg_temp.expect_error($q$select public.stock_save_supplier(gen_random_uuid(), 'S', null, null, null, null, true, 1, gen_random_uuid())$q$, '42501', 'catalog_item_unavailable');
  perform pg_temp.expect_error(format($q$select public.stock_save_supplier(%L, 'ใหม่', null, null, null, null, true, 7, gen_random_uuid())$q$, v_id), 'PT409', 'stale_supplier');
  v_r := public.stock_save_supplier(v_id, 'ร้านวัสดุ 2', '', '', '', '', true, 1, gen_random_uuid());
  if (v_r->>'version')::int <> 2 then raise exception 'Supplier update must bump the version: %', v_r; end if;
  perform pg_temp.expect_error(format($q$select public.stock_save_supplier(%L, 'ซ้ำ', null, null, null, null, true, 1, gen_random_uuid())$q$, v_id), 'PT409', 'stale_supplier');
  v_row := (select s from jsonb_array_elements(public.stock_catalog()->'suppliers') s where (s->>'id')::uuid = v_id);
  if v_row->>'name' <> 'ร้านวัสดุ 2' or v_row->'tax_id' <> 'null'::jsonb or v_row->'phone' <> 'null'::jsonb then raise exception 'Blank supplier fields must be stored as null: %', v_row; end if;
  v_r := public.stock_save_supplier(v_id, 'ร้านวัสดุ 2', null, null, null, null, false, 2, gen_random_uuid());
  v_row := (select s from jsonb_array_elements(public.stock_catalog()->'suppliers') s where (s->>'id')::uuid = v_id);
  if (v_row->>'is_active')::boolean is not false then raise exception 'Supplier must deactivate and still be listed: %', v_row; end if;
  v_r := public.stock_save_supplier(v_id, 'ร้านวัสดุ 2', null, null, null, null, true, (v_r->>'version')::bigint, gen_random_uuid());
  v_row := (select s from jsonb_array_elements(public.stock_catalog()->'suppliers') s where (s->>'id')::uuid = v_id);
  if (v_row->>'is_active')::boolean is not true then raise exception 'Supplier must reactivate: %', v_row; end if;
end $$;

-- stock_catalog: stock.view only, every row with is_active, exactly the documented fields (no cost, no legacy_id, no audit columns).
select pg_temp.as_user('97000000-0000-4000-a000-000000000002');
select public.sales_set_capability('97000000-0000-4000-a000-000000000003', 'stock.view', 'all', true, gen_random_uuid());
select pg_temp.as_user('97000000-0000-4000-a000-000000000003');
do $$ declare v_c jsonb := public.stock_catalog(); v_keys text;
begin
  if (select array_agg(k order by k) from jsonb_object_keys(v_c) k) is distinct from array['expense_categories', 'products', 'suppliers', 'units'] then
    raise exception 'Catalog top-level keys are wrong: %', v_c;
  end if;
  select string_agg(distinct k, ',' order by k) into v_keys from jsonb_array_elements(v_c->'products') p, jsonb_object_keys(p) k;
  if v_keys <> 'id,is_active,name,qty_decimals,unit_id,version' then raise exception 'Product fields are wrong: %', v_keys; end if;
  select string_agg(distinct k, ',' order by k) into v_keys from jsonb_array_elements(v_c->'suppliers') p, jsonb_object_keys(p) k;
  if v_keys <> 'address,contact,id,is_active,name,phone,tax_id,version' then raise exception 'Supplier fields are wrong: %', v_keys; end if;
  select string_agg(distinct k, ',' order by k) into v_keys from jsonb_array_elements(v_c->'units') p, jsonb_object_keys(p) k;
  if v_keys <> 'id,is_active,label' then raise exception 'Unit fields are wrong: %', v_keys; end if;
  select string_agg(distinct k, ',' order by k) into v_keys from jsonb_array_elements(v_c->'expense_categories') p, jsonb_object_keys(p) k;
  if v_keys <> 'id,is_active,label' then raise exception 'Category fields are wrong: %', v_keys; end if;
  if not exists (select 1 from jsonb_array_elements(v_c->'units') u where (u->>'is_active')::boolean is false)
    or not exists (select 1 from jsonb_array_elements(v_c->'units') u where (u->>'is_active')::boolean is true) then
    raise exception 'Catalog must list active and inactive units';
  end if;
end $$;
-- stock.view alone reads the catalog and maintains nothing.
do $$ begin
  perform pg_temp.expect_error(format($q$select public.stock_save_product(null, 'P', %L, 0, true, null, gen_random_uuid())$q$, current_setting('sc.unit')), '42501', 'sales_permission_denied');
  perform pg_temp.expect_error($q$select public.stock_save_supplier(null, 'S', null, null, null, null, true, null, gen_random_uuid())$q$, '42501', 'sales_permission_denied');
end $$;

-- Executive can maintain products and suppliers by default.
select pg_temp.as_user('97000000-0000-4000-a000-000000000002');
do $$ begin
  perform public.stock_save_product(null, 'Exec product', current_setting('sc.unit')::uuid, 1, true, null, gen_random_uuid());
  perform public.stock_save_supplier(null, 'Exec supplier', null, null, null, null, true, null, gen_random_uuid());
end $$;

-- Audit: one event per saved entity with case_id null, and no contact data in supplier events.
reset role;
do $$ begin
  if (select count(*) from private.sales_events where action = 'stock.product.save' and detail->>'entity' = 'product'
      and detail->>'entity_id' = current_setting('sc.product') and case_id is null) <> 5 then
    raise exception 'Every product save (create, update, unit change, deactivate, reactivate) must write one audit event';
  end if;
  if (select count(*) from private.sales_events where action = 'stock.supplier.save' and detail->>'entity_id' = current_setting('sc.supplier') and case_id is null) <> 4 then
    raise exception 'Every supplier save must write one audit event';
  end if;
  if exists (select 1 from private.sales_events where action = 'stock.supplier.save' and (detail ? 'phone' or detail ? 'tax_id' or detail ? 'address' or detail ? 'contact')) then
    raise exception 'Supplier audit events must not carry contact data';
  end if;
  if (select count(*) from private.sales_events where action = 'stock.unit.save' and detail->>'entity' = 'unit' and detail->>'entity_id' = current_setting('sc.unit')) < 3 then
    raise exception 'Unit saves must be audited';
  end if;
  if not exists (select 1 from private.sales_events where action = 'stock.expense_category.save' and detail->>'entity' = 'expense_category') then
    raise exception 'Category saves must be audited';
  end if;
end $$;

select 'PASS: Stock catalog: units and categories Executive-only, products and suppliers need their grant plus stock.view, replay, conflict, stale versions, validation codes, qty_decimals 0..3, deactivate and reactivate, catalog fields and seed' as result;
rollback;

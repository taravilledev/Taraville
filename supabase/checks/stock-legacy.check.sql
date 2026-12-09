-- Disposable local PostgreSQL ONLY, after all migrations. Run inside begin ... rollback:
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -X -v ON_ERROR_STOP=1 -c 'begin' -f supabase/checks/stock-legacy.check.sql -c 'rollback'
-- No remote execution. BKP Stock B16 (ADR 0074): legacy picker. Fixtures carry their own ids and the marker ZZLEG, so the check passes on a database
-- that already holds the real staging rows and earlier runs' rows. Every fixture and mutation rolls back.
\set ON_ERROR_STOP on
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
-- legacy ids of one picker page, in order
create function pg_temp.page(p_kind text, p_search text, p_status text, p_sort text, p_limit integer, p_offset integer) returns text[]
language sql as $$
  select coalesce(array_agg(r->>'legacy_id' order by o), '{}') from jsonb_array_elements(public.stock_legacy_items(p_kind, p_search, p_status, p_sort, p_limit, p_offset)->'rows') with ordinality t(r, o)
$$;

-- 1 Executive, 2 product grant, 3 supplier grant, 4 product grant + cost_view, 5 no grant, 6 Sale with product grant but no stock.view.
insert into auth.users(id) values
 ('9b000000-0000-4000-a000-000000000001'), ('9b000000-0000-4000-a000-000000000002'), ('9b000000-0000-4000-a000-000000000003'),
 ('9b000000-0000-4000-a000-000000000004'), ('9b000000-0000-4000-a000-000000000005'), ('9b000000-0000-4000-a000-000000000006');
insert into public.staff(id, full_name, role, is_active) values
 ('9b000000-0000-4000-a000-000000000001', 'Legacy check Executive', 'executive', true),
 ('9b000000-0000-4000-a000-000000000002', 'Legacy check Product', 'sale', true),
 ('9b000000-0000-4000-a000-000000000003', 'Legacy check Supplier', 'sale', true),
 ('9b000000-0000-4000-a000-000000000004', 'Legacy check Product+cost', 'sale', true),
 ('9b000000-0000-4000-a000-000000000005', 'Legacy check None', 'sale', true),
 ('9b000000-0000-4000-a000-000000000006', 'Legacy check No view', 'sale', true)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
-- ADR 0080: Staff (stored 'sale') holds every default grant. These fixtures model people with no grants: switch every action off,
-- then each case below enables only what it tests.
insert into private.sales_capabilities(staff_id, action, enabled, scope, changed_by)
select s.id, a, false, 'all', s.id from public.staff s cross join unnest(array['case.view','case.create','case.edit','financial.view','financial.prepare','financial.confirm','receipt.issue','receipt.cancel','refund.request','refund.approve','refund.pay','contract.sign','contract.amend','contract.cancel','billing.issue','acceptance.record','catalog.manage','stock.view','stock.cost_view','stock.receive','stock.issue','stock.product.maintain','stock.supplier.maintain','stock.project.maintain','website.manage']) a
where s.role = 'sale' and s.id::text like '9b000000-%'
on conflict (staff_id, action) do update set enabled = false, scope = 'all';


-- Fixtures (invented values). Units: one active, one inactive. P6 already exists in the catalog under its legacy id.
insert into private.stock_units (id, label, is_active) values
 ('9b200000-0000-4000-a000-000000000001', 'ZZLEG Bag', true), ('9b200000-0000-4000-a000-000000000002', 'ZZLEG Off', false);
insert into private.stock_products (id, name, unit_id, created_by, legacy_id) values
 ('9b300000-0000-4000-a000-000000000006', 'ZZLEG existing', '9b200000-0000-4000-a000-000000000001', '9b000000-0000-4000-a000-000000000001', 'ZZLEG-P6');
insert into private.stock_legacy_items (id, kind, legacy_id, name, business, unit_label, times_bought, last_bought, last_price_centi, dup_group, legacy_balance, last_supplier) values
 ('9b100000-0000-4000-a000-000000000001', 'product', 'ZZLEG-P1', 'ZZLEG alpha', 'b1', 'ZZLEG Bag', 10, '2026-01-10', 123450, null, 12.5, 'ZZLEG Supplier A'),
 ('9b100000-0000-4000-a000-000000000002', 'product', 'ZZLEG-P2', 'ZZLEG beta', 'b1', '  zzleg bag ', 7, '2026-02-01', 5000, null, -3, null),
 ('9b100000-0000-4000-a000-000000000003', 'product', 'ZZLEG-P3', 'ZZLEG gamma', 'b2', 'ZZLEG NewUnit', 5, '2026-03-01', null, null, 0, 'ZZLEG Supplier B'),
 ('9b100000-0000-4000-a000-000000000004', 'product', 'ZZLEG-P4', 'ZZLEG dup one', 'b1', 'ZZLEG Bag', 3, '2026-01-05', 100, 'ZZLEG-G1', null, null),
 ('9b100000-0000-4000-a000-000000000005', 'product', 'ZZLEG-P5', 'ZZLEG dup two', 'b2', 'ZZLEG Bag', 2, '2026-01-06', 200, 'ZZLEG-G1', null, null),
 ('9b100000-0000-4000-a000-000000000006', 'product', 'ZZLEG-P6', 'ZZLEG linked', 'b1', 'ZZLEG Bag', 1, null, null, null, null, null),
 ('9b100000-0000-4000-a000-000000000007', 'product', 'ZZLEG-P7', 'ZZLEG inactive unit', 'b1', 'ZZLEG Off', 1, null, null, null, null, null),
 ('9b100000-0000-4000-a000-000000000008', 'product', 'ZZLEG-P8', 'ZZLEG skipme', 'b1', 'ZZLEG Bag', 0, null, null, null, null, null);
insert into private.stock_legacy_items (id, kind, legacy_id, name, times_bought, last_bought, total_cents, tax_id, contact, phone, address) values
 ('9b110000-0000-4000-a000-000000000001', 'supplier', 'ZZLEG-S1', 'ZZLEG Supplier A', 4, '2026-02-02', 500000, 'ZZLEGTAX0001', 'Invented Contact', '0800000001', 'Invented address 1'),
 ('9b110000-0000-4000-a000-000000000002', 'supplier', 'ZZLEG-S2', 'ZZLEG Supplier B', 9, null, 700, null, null, null, null);

-- Shape and privileges.
do $$ declare v_sig text;
begin
  foreach v_sig in array array['stock_legacy_items(text,text,text,text,integer,integer,boolean)', 'stock_legacy_import(text,uuid[],uuid)', 'stock_legacy_skip(text,uuid[],boolean,uuid)'] loop
    if has_function_privilege('anon', 'public.' || v_sig, 'EXECUTE') or has_function_privilege('public', 'public.' || v_sig, 'EXECUTE')
      or has_function_privilege('anon', 'private.' || v_sig, 'EXECUTE') or has_function_privilege('public', 'private.' || v_sig, 'EXECUTE') then
      raise exception '% must not be executable by anon or public', v_sig;
    end if;
    if not has_function_privilege('authenticated', 'public.' || v_sig, 'EXECUTE') or not has_function_privilege('authenticated', 'private.' || v_sig, 'EXECUTE') then
      raise exception '% must be executable by authenticated', v_sig;
    end if;
  end loop;
  if has_table_privilege('authenticated', 'private.stock_legacy_items', 'SELECT') or has_table_privilege('anon', 'private.stock_legacy_items', 'SELECT')
    or has_table_privilege('authenticated', 'private.stock_legacy_items', 'INSERT') or has_table_privilege('authenticated', 'private.stock_legacy_items', 'UPDATE') then
    raise exception 'API roles must not touch the staging table';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'private.stock_legacy_items'::regclass) then raise exception 'RLS must be on'; end if;
  perform pg_temp.expect_error($q$insert into private.stock_legacy_items (kind, legacy_id, name) values ('job', 'x', 'x')$q$, '23514');
  perform pg_temp.expect_error($q$insert into private.stock_legacy_items (kind, legacy_id, name, decision) values ('product', 'ZZLEG-bad', 'x', 'imported')$q$, '23514');
  perform pg_temp.expect_error($q$insert into private.stock_legacy_items (kind, legacy_id, name) values ('product', 'ZZLEG-P1', 'dup')$q$, '23505');
end $$;

-- Grants (the Executive is the granter).
set local role authenticated;
select pg_temp.as_user('9b000000-0000-4000-a000-000000000001');
select public.sales_set_capability(u, 'stock.view', 'all', true, gen_random_uuid())
  from unnest(array['9b000000-0000-4000-a000-000000000002', '9b000000-0000-4000-a000-000000000003', '9b000000-0000-4000-a000-000000000004']::uuid[]) u;
select public.sales_set_capability('9b000000-0000-4000-a000-000000000002', 'stock.product.maintain', 'all', true, gen_random_uuid());
select public.sales_set_capability('9b000000-0000-4000-a000-000000000003', 'stock.supplier.maintain', 'all', true, gen_random_uuid());
select public.sales_set_capability('9b000000-0000-4000-a000-000000000004', 'stock.product.maintain', 'all', true, gen_random_uuid());
select public.sales_set_capability('9b000000-0000-4000-a000-000000000004', 'stock.supplier.maintain', 'all', true, gen_random_uuid());
select public.sales_set_capability('9b000000-0000-4000-a000-000000000004', 'stock.cost_view', 'all', true, gen_random_uuid());
select public.sales_set_capability('9b000000-0000-4000-a000-000000000006', 'stock.product.maintain', 'all', true, gen_random_uuid());

-- Grants per kind. A grant for the other kind, no grant, and no stock.view are all refused; a bad kind is a 22023.
do $$ begin
  perform pg_temp.as_user('9b000000-0000-4000-a000-000000000005');
  perform pg_temp.expect_error($q$select public.stock_legacy_items('product', null, null, null, null, null)$q$, '42501', 'sales_permission_denied');
  perform pg_temp.expect_error($q$select public.stock_legacy_items('supplier', null, null, null, null, null)$q$, '42501', 'sales_permission_denied');
  perform pg_temp.expect_error(format($q$select public.stock_legacy_import('product', array[%L]::uuid[], gen_random_uuid())$q$, '9b100000-0000-4000-a000-000000000001'), '42501', 'sales_permission_denied');
  perform pg_temp.expect_error(format($q$select public.stock_legacy_skip('supplier', array[%L]::uuid[], true, gen_random_uuid())$q$, '9b110000-0000-4000-a000-000000000001'), '42501', 'sales_permission_denied');
  perform pg_temp.as_user('9b000000-0000-4000-a000-000000000006');
  perform pg_temp.expect_error($q$select public.stock_legacy_items('product', null, null, null, null, null)$q$, '42501', 'sales_permission_denied');
  perform pg_temp.as_user('9b000000-0000-4000-a000-000000000002'); -- product only
  perform public.stock_legacy_items('product', 'zzleg', null, null, null, null);
  perform pg_temp.expect_error($q$select public.stock_legacy_items('supplier', null, null, null, null, null)$q$, '42501', 'sales_permission_denied');
  perform pg_temp.expect_error(format($q$select public.stock_legacy_import('supplier', array[%L]::uuid[], gen_random_uuid())$q$, '9b110000-0000-4000-a000-000000000001'), '42501', 'sales_permission_denied');
  perform pg_temp.expect_error($q$select public.stock_legacy_items('job', null, null, null, null, null)$q$, '22023', 'invalid_kind');
  perform pg_temp.expect_error($q$select public.stock_legacy_items(null, null, null, null, null, null)$q$, '22023', 'invalid_kind');
  perform pg_temp.expect_error($q$select public.stock_legacy_import('job', array[gen_random_uuid()], gen_random_uuid())$q$, '22023', 'invalid_kind');
  perform pg_temp.expect_error($q$select public.stock_legacy_items('product', null, 'bogus', null, null, null)$q$, '22023', 'invalid_legacy_filter');
  perform pg_temp.expect_error($q$select public.stock_legacy_items('product', null, null, 'bogus', null, null)$q$, '22023', 'invalid_legacy_filter');
  perform pg_temp.as_user('9b000000-0000-4000-a000-000000000003'); -- supplier only
  perform public.stock_legacy_items('supplier', 'zzleg', null, null, null, null);
  perform pg_temp.expect_error($q$select public.stock_legacy_items('product', null, null, null, null, null)$q$, '42501', 'sales_permission_denied');
end $$;

-- Reads: cost fields only with stock.cost_view; filters, sort, counts, paging on the fixture rows.
do $$ declare v jsonb; v_row jsonb;
begin
  perform pg_temp.as_user('9b000000-0000-4000-a000-000000000002');
  v := public.stock_legacy_items('product', 'ZZLEG alpha', 'all', null, null, null); -- search ignores case
  if v->>'total_count' <> '1' or v->'rows'->0->>'legacy_id' <> 'ZZLEG-P1' then raise exception 'Search by name: %', v; end if;
  v_row := v->'rows'->0;
  if v_row ? 'last_price_centi' or v_row ? 'total_cents' or v_row ? 'tax_id' then raise exception 'No cost field for a user without stock.cost_view: %', v_row; end if;
  if v_row->>'unit_label' <> 'ZZLEG Bag' or (v_row->>'times_bought')::int <> 10 or v_row->>'last_bought' <> '2026-01-10' or v_row->>'group_size' <> '1' or v_row->>'decision' is not null then
    raise exception 'Row shape: %', v_row;
  end if;
  -- B16b: the old-system hint. A positive balance is sent as text, a zero or negative one as null; suppliers carry neither key.
  v := public.stock_legacy_items('product', 'zzleg', 'all', 'name', null, null);
  if (select jsonb_agg(jsonb_build_array(r->>'legacy_id', r->>'legacy_balance', r->>'last_supplier') order by r->>'legacy_id')
      from jsonb_array_elements(v->'rows') r where r->>'legacy_id' in ('ZZLEG-P1', 'ZZLEG-P2', 'ZZLEG-P3'))
      <> '[["ZZLEG-P1", "12.500", "ZZLEG Supplier A"], ["ZZLEG-P2", null, null], ["ZZLEG-P3", null, "ZZLEG Supplier B"]]'::jsonb then
    raise exception 'Old-system hint per row: %', v;
  end if;
  v := public.stock_legacy_items('product', 'zzleg', null, null, null, null, true);
  if pg_temp.page('product', 'zzleg', 'all', null, 50, 0) = array['ZZLEG-P1'] or v->>'total_count' <> '1' or v->'rows'->0->>'legacy_id' <> 'ZZLEG-P1'
    or v->'counts' <> '{"undecided": 1, "imported": 0, "skipped": 0, "left": 1}'::jsonb then
    raise exception 'Left filter keeps only a positive balance and its counts follow it: %', v;
  end if;
  perform pg_temp.as_user('9b000000-0000-4000-a000-000000000004');
  v_row := public.stock_legacy_items('product', 'zzleg alpha', 'all', null, null, null)->'rows'->0;
  if v_row->>'last_price_centi' <> '123450' then raise exception 'cost_view user sees the last price: %', v_row; end if;
  v_row := public.stock_legacy_items('supplier', 'zzleg supplier a', 'all', null, null, null)->'rows'->0;
  if v_row->>'total_cents' <> '500000' or v_row->>'tax_id' <> 'ZZLEGTAX0001' or v_row->>'phone' <> '0800000001' or v_row->>'contact' <> 'Invented Contact' then raise exception 'Supplier row: %', v_row; end if;
  perform pg_temp.as_user('9b000000-0000-4000-a000-000000000003'); -- supplier grant without cost_view
  v_row := public.stock_legacy_items('supplier', 'zzleg supplier a', 'all', null, null, null)->'rows'->0;
  if v_row ? 'total_cents' or v_row->>'tax_id' <> 'ZZLEGTAX0001' then raise exception 'Supplier totals hidden without cost_view: %', v_row; end if;
  v := public.stock_legacy_items('supplier', 'zzlegtax', 'all', null, null, null); -- supplier search also matches the tax id
  if v->>'total_count' <> '1' then raise exception 'Supplier search by tax id: %', v; end if;
  perform pg_temp.as_user('9b000000-0000-4000-a000-000000000004');
  v := public.stock_legacy_items('product', 'zzlegtax', 'all', null, null, null); -- a product search does not
  if v->>'total_count' <> '0' then raise exception 'Product search must not read tax ids: %', v; end if;

  perform pg_temp.as_user('9b000000-0000-4000-a000-000000000002');
  v := public.stock_legacy_items('product', 'zzleg', null, null, null, null);
  if v->'counts' <> '{"undecided": 8, "imported": 0, "skipped": 0, "left": 1}'::jsonb or v->>'total_count' <> '8' then raise exception 'Initial counts: %', v; end if;
  if pg_temp.page('product', 'zzleg', 'all', 'most_bought', 50, 0) <> array['ZZLEG-P1','ZZLEG-P2','ZZLEG-P3','ZZLEG-P4','ZZLEG-P5','ZZLEG-P7','ZZLEG-P6','ZZLEG-P8'] then
    raise exception 'most_bought order: %', pg_temp.page('product', 'zzleg', 'all', 'most_bought', 50, 0);
  end if;
  if pg_temp.page('product', 'zzleg', 'all', null, 50, 0) <> pg_temp.page('product', 'zzleg', 'all', 'most_bought', 50, 0) then raise exception 'most_bought is the default'; end if;
  if pg_temp.page('product', 'zzleg', 'all', 'recent', 50, 0) <> array['ZZLEG-P3','ZZLEG-P2','ZZLEG-P1','ZZLEG-P5','ZZLEG-P4','ZZLEG-P7','ZZLEG-P6','ZZLEG-P8'] then
    raise exception 'recent order: %', pg_temp.page('product', 'zzleg', 'all', 'recent', 50, 0);
  end if;
  if pg_temp.page('product', 'zzleg', 'all', 'name', 50, 0) <> array['ZZLEG-P1','ZZLEG-P2','ZZLEG-P4','ZZLEG-P5','ZZLEG-P3','ZZLEG-P7','ZZLEG-P6','ZZLEG-P8'] then
    raise exception 'name order: %', pg_temp.page('product', 'zzleg', 'all', 'name', 50, 0);
  end if;
  if pg_temp.page('product', 'zzleg', 'all', 'most_bought', 2, 2) <> array['ZZLEG-P3','ZZLEG-P4'] then raise exception 'limit/offset'; end if;
  if cardinality(pg_temp.page('product', 'zzleg', 'all', 'most_bought', 500, 0)) <> 8 or cardinality(pg_temp.page('product', 'zzleg', 'all', 'most_bought', 0, 0)) <> 1 then
    raise exception 'limit is clamped to 1..100';
  end if;
  if public.stock_legacy_items('product', 'zzleg', 'all', 'most_bought', 2, 0)->>'total_count' <> '8' then raise exception 'total_count ignores paging'; end if;
  v_row := public.stock_legacy_items('product', 'zzleg dup one', 'all', null, null, null)->'rows'->0;
  if v_row->>'group_size' <> '2' or v_row->'group_members'->0->>'name' <> 'ZZLEG dup two' or jsonb_array_length(v_row->'group_members') <> 1 then raise exception 'Duplicate group: %', v_row; end if;
end $$;

-- Import: product with an existing unit (case and spaces ignored), a missing unit, link by legacy id, replay, refusals, atomicity.
do $$ declare v_req uuid := '9b400000-0000-4000-a000-000000000001'; v_req2 uuid := '9b400000-0000-4000-a000-000000000003'; v_r jsonb; v_audit integer; v_units integer; v_n integer;
  p1 constant uuid := '9b100000-0000-4000-a000-000000000001'; p2 constant uuid := '9b100000-0000-4000-a000-000000000002'; p3 constant uuid := '9b100000-0000-4000-a000-000000000003';
  p4 constant uuid := '9b100000-0000-4000-a000-000000000004'; p5 constant uuid := '9b100000-0000-4000-a000-000000000005'; p6 constant uuid := '9b100000-0000-4000-a000-000000000006';
  p7 constant uuid := '9b100000-0000-4000-a000-000000000007'; p8 constant uuid := '9b100000-0000-4000-a000-000000000008';
  v_all jsonb;
begin
  perform pg_temp.as_user('9b000000-0000-4000-a000-000000000002');
  -- refusals first: nothing changes
  perform pg_temp.expect_error($q$select public.stock_legacy_import('product', '{}'::uuid[], gen_random_uuid())$q$, '22023', 'invalid_legacy_selection');
  perform pg_temp.expect_error($q$select public.stock_legacy_import('product', null, gen_random_uuid())$q$, '22023', 'invalid_legacy_selection');
  perform pg_temp.expect_error($q$select public.stock_legacy_import('product', array(select gen_random_uuid() from generate_series(1, 201)), gen_random_uuid())$q$, '22023', 'invalid_legacy_selection');
  perform pg_temp.expect_error($q$select public.stock_legacy_import('product', array[gen_random_uuid()], gen_random_uuid())$q$, '22023', 'legacy_item_unavailable');
  perform pg_temp.expect_error($q$select public.stock_legacy_import('product', array['9b110000-0000-4000-a000-000000000001']::uuid[], gen_random_uuid())$q$, '22023', 'legacy_item_unavailable');
  perform pg_temp.expect_error($q$select public.stock_legacy_import('product', array['9b100000-0000-4000-a000-000000000001']::uuid[], null)$q$, '22023', 'request_id_required');
  perform pg_temp.expect_error(format($q$select public.stock_legacy_import('product', array[%L, %L]::uuid[], gen_random_uuid())$q$, p4, p5), '22023', 'duplicate_in_group');
  -- atomic: an inactive unit refuses the whole call, the good row stays undecided
  perform pg_temp.expect_error(format($q$select public.stock_legacy_import('product', array[%L, %L]::uuid[], gen_random_uuid())$q$, p2, p7), '22023', 'legacy_unit_inactive');
  if public.stock_legacy_items('product', 'zzleg beta', 'undecided', null, null, null)->>'total_count' <> '1' then raise exception 'A refused import must change nothing'; end if;

  reset role;
  select count(*) into v_audit from private.sales_events where action = 'stock.legacy.import';
  select count(*) into v_units from private.stock_units where lower(label) like 'zzleg%';
  set local role authenticated;
  perform pg_temp.as_user('9b000000-0000-4000-a000-000000000002');

  v_r := public.stock_legacy_import('product', array[p1, p2], v_req); -- P1 reuses the unit, P2 has it with other case and spaces
  if (v_r->>'imported')::int <> 2 or jsonb_array_length(v_r->'ids') <> 2 then raise exception 'Import result: %', v_r; end if;
  if public.stock_legacy_import('product', array[p2, p1], v_req) is distinct from v_r then raise exception 'Replay must return the same result (order of ids does not matter)'; end if;
  perform pg_temp.expect_error(format($q$select public.stock_legacy_import('product', array[%L]::uuid[], %L)$q$, p1, v_req), '22023', 'request_conflict');
  v_r := public.stock_legacy_import('product', array[p1], gen_random_uuid()); -- already imported: a no-op
  if (v_r->>'imported')::int <> 0 then raise exception 'Re-import must be a no-op: %', v_r; end if;
  v_r := public.stock_legacy_import('product', array[p3], gen_random_uuid()); -- creates the unit
  if (v_r->>'imported')::int <> 1 then raise exception 'Import P3: %', v_r; end if;
  v_r := public.stock_legacy_import('product', array[p6], gen_random_uuid()); -- links to the catalog row that already has this legacy id
  if v_r->'ids'->>0 <> '9b300000-0000-4000-a000-000000000006' then raise exception 'P6 must link to the existing product: %', v_r; end if;
  v_r := public.stock_legacy_import('product', array[p4], gen_random_uuid());
  if (v_r->>'imported')::int <> 1 then raise exception 'Import P4: %', v_r; end if;
  perform pg_temp.expect_error(format($q$select public.stock_legacy_import('product', array[%L]::uuid[], gen_random_uuid())$q$, p5), '22023', 'group_already_imported');

  reset role;
  if (select count(*) from private.stock_units where lower(label) like 'zzleg%') <> v_units + 1 then raise exception 'Exactly one unit (ZZLEG NewUnit) is created'; end if;
  if not exists (select 1 from private.stock_units where label = 'ZZLEG NewUnit' and is_active) then raise exception 'The new unit is active'; end if;
  select count(*) into v_n from private.stock_products where legacy_id like 'ZZLEG-%';
  if v_n <> 5 then raise exception 'Products with a ZZLEG legacy id: %, wanted 5 (P1, P2, P3, P4 and the existing P6)', v_n; end if;
  if (select count(*) from private.stock_products p join private.stock_units u on u.id = p.unit_id
      where p.legacy_id in ('ZZLEG-P1', 'ZZLEG-P2', 'ZZLEG-P4') and u.id = '9b200000-0000-4000-a000-000000000001' and p.qty_decimals = 0 and p.is_active
        and p.created_by = '9b000000-0000-4000-a000-000000000002' and p.name like 'ZZLEG %') <> 3 then
    raise exception 'Imported products: name, unit reused, qty_decimals 0, active, created_by the actor';
  end if;
  if not exists (select 1 from private.stock_products p join private.stock_units u on u.id = p.unit_id where p.legacy_id = 'ZZLEG-P3' and u.label = 'ZZLEG NewUnit') then
    raise exception 'P3 must use the created unit';
  end if;
  if (select count(*) from private.stock_legacy_items where id in (p1, p2, p3, p4, p6) and decision = 'imported' and catalog_id is not null
        and decided_by = '9b000000-0000-4000-a000-000000000002' and decided_at is not null) <> 5 then
    raise exception 'Imported rows must carry decision, actor, time and catalog id';
  end if;
  if (select count(*) from private.sales_events where action = 'stock.legacy.import') <> v_audit + 4 then raise exception 'One audit event per import that changed something (4 calls)'; end if;
  if not exists (select 1 from private.sales_events where action = 'stock.legacy.import' and detail = '{"kind": "product", "count": 2}'::jsonb and actor_id = '9b000000-0000-4000-a000-000000000002') then
    raise exception 'Audit detail holds kind and count only';
  end if;
  set local role authenticated;
  perform pg_temp.as_user('9b000000-0000-4000-a000-000000000002');

  -- the list after importing: P5 folds away behind P4, counts follow
  v_all := public.stock_legacy_items('product', 'zzleg', null, null, null, null);
  if v_all->'counts' <> '{"undecided": 2, "imported": 5, "skipped": 0, "left": 1}'::jsonb or v_all->>'total_count' <> '2' then raise exception 'Counts after import: %', v_all; end if;
  if pg_temp.page('product', 'zzleg', 'undecided', 'name', 50, 0) <> array['ZZLEG-P7','ZZLEG-P8'] then
    raise exception 'A duplicate of an imported row folds away from the undecided list: %', pg_temp.page('product', 'zzleg', 'undecided', 'name', 50, 0);
  end if;
  if not 'ZZLEG-P5' = any(pg_temp.page('product', 'zzleg', 'all', 'name', 50, 0)) then raise exception 'The folded row is still listed under all'; end if;
  v_all := public.stock_legacy_items('product', 'zzleg dup two', 'all', null, null, null)->'rows'->0;
  if v_all->>'group_imported_id' <> p4::text or v_all->>'decision' is not null then raise exception 'P5 points at the imported member: %', v_all; end if;
  v_all := public.stock_legacy_items('product', 'zzleg alpha', 'imported', null, null, null)->'rows'->0;
  if v_all->>'decided_by_name' <> 'Legacy check Product' or (v_all->>'catalog_id') is null or v_all->>'decision' <> 'imported' then raise exception 'Imported row: %', v_all; end if;

  -- skip: P8 hidden and put back; an imported row refuses; a skipped row can still be imported
  v_r := public.stock_legacy_skip('product', array[p8], true, v_req2);
  if (v_r->>'changed')::int <> 1 then raise exception 'Skip P8: %', v_r; end if;
  if public.stock_legacy_skip('product', array[p8], true, v_req2) is distinct from v_r then raise exception 'Skip replay'; end if;
  if pg_temp.page('product', 'zzleg', 'skipped', null, 50, 0) <> array['ZZLEG-P8'] then raise exception 'Skipped list'; end if;
  if public.stock_legacy_items('product', 'zzleg', null, null, null, null)->'counts' <> '{"undecided": 1, "imported": 5, "skipped": 1, "left": 1}'::jsonb then raise exception 'Counts after skip'; end if;
  v_r := public.stock_legacy_skip('product', array[p8], true, gen_random_uuid()); -- skipping a skipped row changes nothing
  if (v_r->>'changed')::int <> 0 then raise exception 'Skip of a skipped row is a no-op: %', v_r; end if;
  perform pg_temp.expect_error(format($q$select public.stock_legacy_skip('product', array[%L]::uuid[], true, gen_random_uuid())$q$, p1), '22023', 'legacy_already_imported');
  perform pg_temp.expect_error(format($q$select public.stock_legacy_skip('product', array[%L]::uuid[], false, gen_random_uuid())$q$, p1), '22023', 'legacy_already_imported');
  perform pg_temp.expect_error($q$select public.stock_legacy_skip('product', array[gen_random_uuid()], true, gen_random_uuid())$q$, '22023', 'legacy_item_unavailable');
  perform pg_temp.expect_error(format($q$select public.stock_legacy_skip('product', array[%L]::uuid[], null, gen_random_uuid())$q$, p8), '22023', 'invalid_legacy_selection');
  perform pg_temp.expect_error($q$select public.stock_legacy_skip('product', '{}'::uuid[], true, gen_random_uuid())$q$, '22023', 'invalid_legacy_selection');
  v_r := public.stock_legacy_skip('product', array[p8], false, gen_random_uuid());
  if (v_r->>'changed')::int <> 1 or pg_temp.page('product', 'zzleg skipme', 'undecided', null, 50, 0) <> array['ZZLEG-P8'] then raise exception 'Un-skip P8: %', v_r; end if;
  perform public.stock_legacy_skip('product', array[p8], true, gen_random_uuid());
  v_r := public.stock_legacy_import('product', array[p8], gen_random_uuid()); -- "เอามา" overrides an earlier "ไม่เอา"
  if (v_r->>'imported')::int <> 1 then raise exception 'A skipped row can be imported: %', v_r; end if;
  -- a row can be skipped while its group has an imported member (P5), and the group stays folded
  v_r := public.stock_legacy_skip('product', array[p5], true, gen_random_uuid());
  if (v_r->>'changed')::int <> 1 then raise exception 'Skip P5: %', v_r; end if;
  perform pg_temp.expect_error(format($q$select public.stock_legacy_import('product', array[%L]::uuid[], gen_random_uuid())$q$, p5), '22023', 'group_already_imported');
end $$;

-- Suppliers: import with contact details, replay, link by legacy id, audit without contact details.
do $$ declare v_r jsonb; v_req uuid := '9b400000-0000-4000-a000-000000000002'; v_audit integer; v_s private.stock_suppliers;
  s1 constant uuid := '9b110000-0000-4000-a000-000000000001'; s2 constant uuid := '9b110000-0000-4000-a000-000000000002';
begin
  perform pg_temp.as_user('9b000000-0000-4000-a000-000000000003');
  perform pg_temp.expect_error(format($q$select public.stock_legacy_import('product', array[%L]::uuid[], gen_random_uuid())$q$, '9b100000-0000-4000-a000-000000000001'), '42501', 'sales_permission_denied');
  v_r := public.stock_legacy_import('supplier', array[s1, s2], v_req);
  if (v_r->>'imported')::int <> 2 then raise exception 'Supplier import: %', v_r; end if;
  if public.stock_legacy_import('supplier', array[s1, s2], v_req) is distinct from v_r then raise exception 'Supplier replay'; end if;
  reset role;
  select * into v_s from private.stock_suppliers where legacy_id = 'ZZLEG-S1';
  if v_s.name <> 'ZZLEG Supplier A' or v_s.tax_id <> 'ZZLEGTAX0001' or v_s.contact <> 'Invented Contact' or v_s.phone <> '0800000001' or v_s.address <> 'Invented address 1'
    or not v_s.is_active or v_s.created_by <> '9b000000-0000-4000-a000-000000000003' then raise exception 'Supplier row: %', v_s; end if;
  select * into v_s from private.stock_suppliers where legacy_id = 'ZZLEG-S2';
  if v_s.tax_id is not null or v_s.phone is not null then raise exception 'Empty supplier fields stay null: %', v_s; end if;
  select count(*) into v_audit from private.sales_events where action = 'stock.legacy.import' and detail = '{"kind": "supplier", "count": 2}'::jsonb;
  if v_audit <> 1 then raise exception 'Supplier audit event: %', v_audit; end if;
  if exists (select 1 from private.sales_events where action like 'stock.legacy.%' and detail::text like '%Invented%') then raise exception 'Audit must not hold contact details'; end if;
  set local role authenticated;
  perform pg_temp.as_user('9b000000-0000-4000-a000-000000000003');
  if public.stock_legacy_items('supplier', 'zzleg supplier', null, null, null, null)->'counts' <> '{"undecided": 0, "imported": 2, "skipped": 0, "left": 0}'::jsonb then raise exception 'Supplier counts'; end if;
  perform pg_temp.expect_error(format($q$select public.stock_legacy_skip('supplier', array[%L]::uuid[], true, gen_random_uuid())$q$, s1), '22023', 'legacy_already_imported');
  -- the Executive may do either kind
  perform pg_temp.as_user('9b000000-0000-4000-a000-000000000001');
  perform public.stock_legacy_items('product', 'zzleg', null, null, null, null);
  perform public.stock_legacy_items('supplier', 'zzleg', null, null, null, null);
end $$;

select 'PASS: stock legacy picker (SQL layer; writes over PostgREST are proved in stock-foundation.check.mts section 15)' as result;

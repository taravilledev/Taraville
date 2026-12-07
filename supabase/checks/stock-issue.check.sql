-- Disposable local PostgreSQL ONLY, after all migrations (supabase migration up on the local stack).
-- No remote execution. Fixtures and mutations roll back. Stock singletons and any existing bills/Lots are reset INSIDE the transaction only.
-- BKP Stock MVP B6: warehouse issue (money, FIFO, gates), stock_on_hand / stock_open_lots / stock_slip, opening replace guard.
-- This session does not load safeupdate (PostgREST sessions do), and concurrency needs two sessions:
-- scripts/stock-foundation.check.mts section 11 covers the issue write path and the last-unit race over HTTP.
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
create function pg_temp.q(p_sql text) returns text language plpgsql security definer as $$
declare v_out text;
begin execute p_sql into v_out; return v_out; end $$;
create function pg_temp.run(p_sql text) returns void language plpgsql security definer as $$
begin execute p_sql; end $$;
create function pg_temp.ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin if p_cond is not true then raise exception 'FAILED: %', p_msg; end if; end $$;
create function pg_temp.today() returns text language sql as $$ select ((now() at time zone 'Asia/Bangkok')::date)::text $$;

-- A warehouse bill with one material line; returns the new Lot id. p_fifo (timestamptz text) overrides fifo_at: one transaction has one now().
create function pg_temp.add_lot(p_product text, p_qty text, p_price text, p_fifo text default null, p_mode text default 'none', p_inv text default '0')
returns uuid language plpgsql as $$
declare v_s jsonb; v_lot uuid;
begin
  v_s := public.stock_save_bill_draft(null, null, jsonb_build_object('supplier_id', '97400000-0000-4000-a000-000000000001',
    'supplier_bill_no', 'ISS-' || gen_random_uuid()::text, 'bill_date', pg_temp.today(), 'vat_mode', p_mode, 'invoice_vat_cents', p_inv),
    jsonb_build_array(jsonb_build_object('kind', 'material', 'product_id', p_product, 'quantity', p_qty, 'unit_price_centi', p_price)), gen_random_uuid());
  perform public.stock_confirm_bill((v_s->>'id')::uuid, (v_s->>'version')::bigint, false, null, null, gen_random_uuid());
  v_lot := pg_temp.q(format($f$select lo.id from private.stock_lots lo join private.stock_bill_lines bl on bl.id = lo.bill_line_id where bl.bill_id = %L$f$, v_s->>'id'))::uuid;
  if p_fifo is not null then perform pg_temp.run(format($f$update private.stock_lots set fifo_at = %L::timestamptz where id = %L$f$, p_fifo, v_lot)); end if;
  return v_lot;
end $$;
create function pg_temp.line(p_product text, p_qty text, p_lot uuid default null) returns jsonb language sql as $$
  select jsonb_build_object('product_id', p_product, 'quantity', p_qty) || case when p_lot is null then '{}'::jsonb else jsonb_build_object('lot_id', p_lot) end $$;
-- Issue to P1: returns the slip id.
create function pg_temp.issue(p_lines jsonb, p_plot text default null, p_note text default null, p_project text default '97600000-0000-4000-a000-000000000001') returns uuid language sql as $$
  select (public.stock_issue(p_project::uuid, p_plot::uuid, p_note, p_lines, gen_random_uuid())->>'id')::uuid $$;
-- 'source/qty/pre/vat' per slip line, in line order.
create function pg_temp.slip_lines(p_slip uuid) returns text language sql as $$
  select pg_temp.q(format($f$select string_agg(lo.source || '/' || trim_scale(sl.quantity)::text || '/' || sl.pre_vat_cents || '/' || sl.vat_cents, ', ' order by sl.line_no)
    from private.stock_slip_lines sl join private.stock_lots lo on lo.id = sl.lot_id where sl.slip_id = %L$f$, p_slip)) $$;
create function pg_temp.lot_open(p_lot uuid) returns text language sql as $$
  select pg_temp.q(format($f$select trim_scale(open_qty)::text || '/' || open_pre_vat_cents || '/' || open_vat_cents from private.stock_lots where id = %L$f$, p_lot)) $$;

-- 1 Sale (no grant), 2 Executive, 3 Staff with every grant, 4 view+issue without cost_view, 5 view+cost_view without issue, 6 view only.
insert into auth.users(id) values
 ('97000000-0000-4000-a000-000000000001'), ('97000000-0000-4000-a000-000000000002'), ('97000000-0000-4000-a000-000000000003'),
 ('97000000-0000-4000-a000-000000000004'), ('97000000-0000-4000-a000-000000000005'), ('97000000-0000-4000-a000-000000000006');
insert into public.staff(id, full_name, role, is_active) values
 ('97000000-0000-4000-a000-000000000001', 'Issue Sale', 'sale', true),
 ('97000000-0000-4000-a000-000000000002', 'Issue Executive', 'executive', true),
 ('97000000-0000-4000-a000-000000000003', 'Issue Full', 'sale', true),
 ('97000000-0000-4000-a000-000000000004', 'Issue No cost view', 'sale', true),
 ('97000000-0000-4000-a000-000000000005', 'Issue No issue', 'sale', true),
 ('97000000-0000-4000-a000-000000000006', 'Issue View only', 'sale', true)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
-- ADR 0080: Staff (stored 'sale') holds every default grant. These fixtures model people with no grants: switch every action off,
-- then each case below enables only what it tests.
insert into private.sales_capabilities(staff_id, action, enabled, scope, changed_by)
select s.id, a, false, 'all', s.id from public.staff s cross join unnest(array['case.view','case.create','case.edit','financial.view','financial.prepare','financial.confirm','receipt.issue','receipt.cancel','refund.request','refund.approve','refund.pay','contract.sign','contract.amend','contract.cancel','billing.issue','acceptance.record','catalog.manage','stock.view','stock.cost_view','stock.receive','stock.issue','stock.product.maintain','stock.supplier.maintain','stock.project.maintain','website.manage']) a
where s.role = 'sale' and s.id::text like '97000000-%'
on conflict (staff_id, action) do update set enabled = false, scope = 'all';


delete from private.stock_bill_files;
delete from private.stock_cost_rows;
delete from private.stock_slip_lines;
delete from private.stock_slips;
delete from private.stock_lots;
delete from private.stock_bill_lines;
delete from private.stock_bills;
delete from private.stock_opening_lines;
delete from private.stock_openings;
update private.stock_settings set cutover_date = null, vat_rate_bp = 700, opening_confirmed_at = null, cutover_locked_at = null, version = 1;

insert into private.stock_units (id, label) values ('97200000-0000-4000-a000-000000000001', 'fixture issue unit');
-- Products: M1/M2/M3 money, F1 opening+bills FIFO, F2 manual Lot, D3 three decimals, INACT inactive, Z no Lots.
insert into private.stock_products (id, name, unit_id, qty_decimals, is_active, created_by) values
 ('97300000-0000-4000-a000-000000000001', 'Issue fx M1', '97200000-0000-4000-a000-000000000001', 0, true, '97000000-0000-4000-a000-000000000002'),
 ('97300000-0000-4000-a000-000000000002', 'Issue fx M2', '97200000-0000-4000-a000-000000000001', 0, true, '97000000-0000-4000-a000-000000000002'),
 ('97300000-0000-4000-a000-000000000003', 'Issue fx M3', '97200000-0000-4000-a000-000000000001', 0, true, '97000000-0000-4000-a000-000000000002'),
 ('97300000-0000-4000-a000-000000000004', 'Issue fx F1', '97200000-0000-4000-a000-000000000001', 0, true, '97000000-0000-4000-a000-000000000002'),
 ('97300000-0000-4000-a000-000000000005', 'Issue fx F2', '97200000-0000-4000-a000-000000000001', 0, true, '97000000-0000-4000-a000-000000000002'),
 ('97300000-0000-4000-a000-000000000006', 'Issue fx D3', '97200000-0000-4000-a000-000000000001', 3, true, '97000000-0000-4000-a000-000000000002'),
 ('97300000-0000-4000-a000-000000000007', 'Issue fx INACT', '97200000-0000-4000-a000-000000000001', 0, false, '97000000-0000-4000-a000-000000000002'),
 ('97300000-0000-4000-a000-000000000008', 'Issue fx Z', '97200000-0000-4000-a000-000000000001', 0, true, '97000000-0000-4000-a000-000000000002');
insert into private.stock_suppliers (id, name, is_active, created_by) values ('97400000-0000-4000-a000-000000000001', 'Issue supplier', true, '97000000-0000-4000-a000-000000000002');
-- Projects: P1 and P2 active, P3 cancelled.
insert into public.projects (id, code, brand, origin, site_name, created_by, create_request_id) values
 ('97600000-0000-4000-a000-000000000001', private.walkin_next_project_code('BKP'), 'BAAN_KUNAPAP', 'stock', 'Issue P1', '97000000-0000-4000-a000-000000000002', gen_random_uuid()),
 ('97600000-0000-4000-a000-000000000002', private.walkin_next_project_code('BKP'), 'BAAN_KUNAPAP', 'stock', 'Issue P2', '97000000-0000-4000-a000-000000000002', gen_random_uuid());
insert into public.projects (id, code, brand, origin, site_name, created_by, create_request_id, status, cancelled_at, cancelled_by, cancel_request_id, cancel_reason) values
 ('97600000-0000-4000-a000-000000000003', private.walkin_next_project_code('BKP'), 'BAAN_KUNAPAP', 'stock', 'Issue P3 cancelled', '97000000-0000-4000-a000-000000000002', gen_random_uuid(),
  'cancelled', now() - interval '10 days', '97000000-0000-4000-a000-000000000002', gen_random_uuid(), 'fixture');
insert into private.stock_project_plots (id, project_id, name, created_by) values
 ('97700000-0000-4000-a000-000000000001', '97600000-0000-4000-a000-000000000001', 'Plot of P1', '97000000-0000-4000-a000-000000000002'),
 ('97700000-0000-4000-a000-000000000002', '97600000-0000-4000-a000-000000000002', 'Plot of P2', '97000000-0000-4000-a000-000000000002');
insert into private.stock_project_plots (id, project_id, name, created_by, is_active) values
 ('97700000-0000-4000-a000-000000000003', '97600000-0000-4000-a000-000000000001', 'Inactive plot of P1', '97000000-0000-4000-a000-000000000002', false);

-- Privileges and shape.
do $$ declare v_sig text;
begin
  foreach v_sig in array array['stock_issue(uuid,uuid,text,jsonb,uuid)', 'stock_on_hand(text,boolean,integer,integer)', 'stock_open_lots(uuid)', 'stock_slip(uuid)'] loop
    if has_function_privilege('anon', 'public.' || v_sig, 'EXECUTE') or has_function_privilege('public', 'public.' || v_sig, 'EXECUTE')
      or has_function_privilege('anon', 'private.' || v_sig, 'EXECUTE') or has_function_privilege('public', 'private.' || v_sig, 'EXECUTE') then
      raise exception '% must not be executable by anon or public', v_sig;
    end if;
    if not has_function_privilege('authenticated', 'public.' || v_sig, 'EXECUTE') or not has_function_privilege('authenticated', 'private.' || v_sig, 'EXECUTE') then
      raise exception '% must be executable by authenticated', v_sig;
    end if;
  end loop;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
    and p.proname in ('stock_issue', 'stock_on_hand', 'stock_open_lots', 'stock_slip') and p.prosecdef) then
    raise exception 'Public wrappers must be security invoker';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private'
    and p.proname in ('stock_issue', 'stock_on_hand', 'stock_open_lots', 'stock_slip') and p.prosecdef group by 1 having count(*) = 4) then
    raise exception 'Private functions must be security definer';
  end if;
end $$;
do $$ begin
  set local role anon;
  perform pg_temp.expect_error($q$select public.stock_issue(gen_random_uuid(), null, null, '[]'::jsonb, gen_random_uuid())$q$, '42501');
  perform pg_temp.expect_error($q$select public.stock_on_hand(null, null, null, null)$q$, '42501');
  perform pg_temp.expect_error($q$select public.stock_open_lots(null)$q$, '42501');
  perform pg_temp.expect_error($q$select public.stock_slip(gen_random_uuid())$q$, '42501');
  reset role;
end $$;

-- Grants and the confirmed opening (cut-over 2026-11-01): F1 5 x 10.00, D3 10.000 x 10.00 total, Z none.
set local role authenticated;
select pg_temp.as_user('97000000-0000-4000-a000-000000000002');
select public.sales_set_capability(a.id::uuid, c, 'all', true, gen_random_uuid())
from (values ('97000000-0000-4000-a000-000000000003', array['stock.view', 'stock.cost_view', 'stock.receive', 'stock.issue']),
  ('97000000-0000-4000-a000-000000000004', array['stock.view', 'stock.issue']),
  ('97000000-0000-4000-a000-000000000005', array['stock.view', 'stock.cost_view']),
  ('97000000-0000-4000-a000-000000000006', array['stock.view'])) a(id, caps), unnest(a.caps) c;
select public.stock_set_cutover('2026-11-01', 1, gen_random_uuid());
do $$ declare v_r jsonb;
begin
  v_r := public.stock_save_opening_draft(null, null, jsonb_build_array(
    jsonb_build_object('product_id', '97300000-0000-4000-a000-000000000004', 'quantity', '5', 'pre_vat_cents', '5000', 'vat_cents', '0'),
    jsonb_build_object('product_id', '97300000-0000-4000-a000-000000000006', 'quantity', '10.000', 'pre_vat_cents', '10000', 'vat_cents', '700')), gen_random_uuid());
  perform public.stock_confirm_opening((v_r->>'id')::uuid, (v_r->>'version')::bigint, null, null, gen_random_uuid());
end $$;
reset role;

-- Opening replace without issues still works (ADR 0068 D8 refuses only after an issue). The first count's Lots are zeroed, the second's carry on.
do $$ declare v_state jsonb; v_r jsonb;
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  v_state := public.stock_opening_state();
  v_r := public.stock_save_opening_draft(null, null, jsonb_build_array(
    jsonb_build_object('product_id', '97300000-0000-4000-a000-000000000004', 'quantity', '5', 'pre_vat_cents', '5000', 'vat_cents', '0'),
    jsonb_build_object('product_id', '97300000-0000-4000-a000-000000000006', 'quantity', '10.000', 'pre_vat_cents', '10000', 'vat_cents', '700')), gen_random_uuid());
  perform public.stock_confirm_opening((v_r->>'id')::uuid, (v_r->>'version')::bigint, (v_state->'confirmed'->>'id')::uuid, 'recount', gen_random_uuid());
  reset role;
  perform pg_temp.ok(pg_temp.q($q$select count(*) from private.stock_lots where open_qty > 0$q$) = '2', 'replace without issues: only the new count is open');
end $$;

-- Refused actors.
do $$ declare v_sql text;
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000001');
  foreach v_sql in array array[
    $q$select public.stock_issue('97600000-0000-4000-a000-000000000001', null, null, '[]'::jsonb, gen_random_uuid())$q$,
    $q$select public.stock_on_hand(null, null, null, null)$q$, $q$select public.stock_open_lots(null)$q$, $q$select public.stock_slip(gen_random_uuid())$q$] loop
    perform pg_temp.expect_error(v_sql, '42501', 'sales_permission_denied');
  end loop;
  -- Without stock.issue (cost_view only, and view only): reads work, the issue is refused.
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000005');
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000004', '1')))$q$, '42501', 'sales_permission_denied');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000006');
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000004', '1')))$q$, '42501', 'sales_permission_denied');
  perform pg_temp.ok(jsonb_array_length(public.stock_open_lots(null)) = 2, 'view-only reads the open Lots');
  reset role;
  perform pg_temp.ok(pg_temp.q($q$select count(*) from private.stock_slips$q$) = '0', 'refused issues left no slip');
end $$;

-- A1 money gates (accountant's expected values). Shares are proportional to what is open, rounded per Lot, ties up.
do $$ declare v_l1 uuid; v_l2 uuid; v_l3 uuid; v_s1 uuid; v_s2 uuid; v_s3 uuid; v_i integer; v_sum bigint := 0; v_min bigint := 0; v_slip uuid; v_row text;
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  -- Lot 100.00 / 3 pieces (3 x 33.3333), VAT 7.00: issued 1 at a time -> 33.33, 33.34, 33.33 and VAT 2.33, 2.34, 2.33.
  v_l1 := pg_temp.add_lot('97300000-0000-4000-a000-000000000001', '3', '333333', null, 'added', '700');
  perform pg_temp.ok(pg_temp.lot_open(v_l1) = '3/10000/700', 'M1 Lot is 100.00 + 7.00');
  v_s1 := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000001', '1')));
  v_s2 := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000001', '1')));
  v_s3 := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000001', '1')));
  perform pg_temp.ok(pg_temp.slip_lines(v_s1) = 'bill/1/3333/233', 'first third: 33.33 + 2.33, got ' || pg_temp.slip_lines(v_s1));
  perform pg_temp.ok(pg_temp.slip_lines(v_s2) = 'bill/1/3334/234', 'second third: 33.34 + 2.34, got ' || pg_temp.slip_lines(v_s2));
  perform pg_temp.ok(pg_temp.slip_lines(v_s3) = 'bill/1/3333/233', 'last third takes what is left: 33.33 + 2.33, got ' || pg_temp.slip_lines(v_s3));
  perform pg_temp.ok(pg_temp.lot_open(v_l1) = '0/0/0', 'M1 Lot empty on all three open columns');
  -- Lot 15.50 over 1,000 pieces, 10 at a time: the shares add to 15.50, none negative, the Lot ends at zero.
  v_l2 := pg_temp.add_lot('97300000-0000-4000-a000-000000000002', '1000', '155');
  perform pg_temp.ok(pg_temp.lot_open(v_l2) = '1000/1550/0', 'M2 Lot is 15.50');
  for v_i in 1 .. 100 loop
    v_slip := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000002', '10')));
  end loop;
  v_sum := pg_temp.q(format($f$select coalesce(sum(pre_vat_cents), 0) from private.stock_slip_lines where lot_id = %L$f$, v_l2))::bigint;
  v_min := pg_temp.q(format($f$select coalesce(min(pre_vat_cents), 0) from private.stock_slip_lines where lot_id = %L$f$, v_l2))::bigint;
  perform pg_temp.ok(v_sum = 1550 and v_min >= 0, format('M2 shares add to 15.50 with no negative share, got %s / %s', v_sum, v_min));
  perform pg_temp.ok(pg_temp.lot_open(v_l2) = '0/0/0', 'M2 Lot ends at zero');
  -- Emptying a Lot takes exactly what is open: 7 pieces, 100.00; take 2 (28.57), then the other 5 take the remaining 71.43.
  v_l3 := pg_temp.add_lot('97300000-0000-4000-a000-000000000003', '7', '142857');
  perform pg_temp.ok(pg_temp.lot_open(v_l3) = '7/10000/0', 'M3 Lot is 100.00');
  v_s1 := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000003', '2')));
  perform pg_temp.ok(pg_temp.slip_lines(v_s1) = 'bill/2/2857/0', 'M3 two of seven: 28.57, got ' || pg_temp.slip_lines(v_s1));
  v_s2 := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000003', '5')));
  perform pg_temp.ok(pg_temp.slip_lines(v_s2) = 'bill/5/7143/0', 'M3 the rest takes exactly what is open, got ' || pg_temp.slip_lines(v_s2));
  perform pg_temp.ok(pg_temp.lot_open(v_l3) = '0/0/0', 'M3 Lot empty');
  -- Stock never goes negative.
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000003', '1')))$q$, '22023', 'insufficient_stock');
  perform pg_temp.ok(pg_temp.lot_open(v_l3) = '0/0/0' and pg_temp.q($q$select count(*) from private.stock_lots where open_qty < 0 or open_pre_vat_cents < 0 or open_vat_cents < 0$q$) = '0',
    'no negative open column anywhere');
  reset role;
end $$;

-- FIFO. F1 has the opening Lot (5 x 10.00 = 50.00, fifo_at = cut-over). B1 shares its fifo_at, B2 is a day later.
do $$ declare v_open uuid; v_b1 uuid; v_b2 uuid; v_fifo text; v_s uuid;
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  v_open := pg_temp.q($q$select id from private.stock_lots where product_id = '97300000-0000-4000-a000-000000000004' and source = 'opening' and open_qty > 0$q$)::uuid;
  v_fifo := pg_temp.q(format($f$select fifo_at::text from private.stock_lots where id = %L$f$, v_open));
  v_b1 := pg_temp.add_lot('97300000-0000-4000-a000-000000000004', '5', '400000', v_fifo);   -- 5 x 40.00 = 200.00
  v_b2 := pg_temp.add_lot('97300000-0000-4000-a000-000000000004', '5', '500000', (v_fifo::timestamptz + interval '1 day')::text); -- 250.00
  perform pg_temp.ok(jsonb_array_length(public.stock_open_lots('97300000-0000-4000-a000-000000000004')) = 3, 'F1 has three open Lots');
  perform pg_temp.ok(public.stock_open_lots('97300000-0000-4000-a000-000000000004')->0->>'source' = 'opening'
    and public.stock_open_lots('97300000-0000-4000-a000-000000000004')->1->>'source' = 'bill'
    and (public.stock_open_lots('97300000-0000-4000-a000-000000000004')->1->>'id')::uuid = v_b1, 'open Lots listed opening first at equal fifo_at, then older, then newer');
  -- Equal fifo_at: the opening Lot goes first, even though its id may sort after the bill Lot's.
  v_s := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000004', '3')));
  perform pg_temp.ok(pg_temp.slip_lines(v_s) = 'opening/3/3000/0', 'opening Lot first at equal fifo_at, 3 of 5 = 30.00, got ' || pg_temp.slip_lines(v_s));
  -- Spans Lots: 2 left in the opening Lot (all of what is open = 20.00), 2 from B1 (2/5 of 200.00 = 80.00).
  v_s := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000004', '4')));
  perform pg_temp.ok(pg_temp.slip_lines(v_s) = 'opening/2/2000/0, bill/2/8000/0', 'spans opening then older bill Lot, got ' || pg_temp.slip_lines(v_s));
  -- Older first: B1 (3 left, 120.00) before B2; 3 from B1 exactly, 2 from B2 (2/5 of 250.00 = 100.00).
  v_s := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000004', '5')));
  perform pg_temp.ok(pg_temp.slip_lines(v_s) = 'bill/3/12000/0, bill/2/10000/0', 'older Lot first then newer, got ' || pg_temp.slip_lines(v_s));
  perform pg_temp.ok(pg_temp.lot_open(v_b2) = '3/15000/0' and pg_temp.lot_open(v_b1) = '0/0/0', 'F1 Lots after the three issues');
  -- Over-issue: 3 left; asking 4 raises insufficient_stock and changes nothing.
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000004', '4')))$q$, '22023', 'insufficient_stock');
  perform pg_temp.ok(pg_temp.lot_open(v_b2) = '3/15000/0', 'a refused issue leaves the Lot untouched');
  reset role;
end $$;

-- Manual Lot (one Lot per line, no spill-over).
do $$ declare v_l1 uuid; v_l2 uuid; v_s uuid; v_slips bigint;
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  v_l1 := pg_temp.add_lot('97300000-0000-4000-a000-000000000005', '5', '100000', '2026-11-10T00:00:00+07');  -- older, 5 x 10.00
  v_l2 := pg_temp.add_lot('97300000-0000-4000-a000-000000000005', '5', '200000', '2026-11-20T00:00:00+07');  -- newer, 5 x 20.00
  v_s := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000005', '2', v_l2)));
  perform pg_temp.ok(pg_temp.slip_lines(v_s) = 'bill/2/4000/0' and pg_temp.lot_open(v_l2) = '3/6000/0' and pg_temp.lot_open(v_l1) = '5/5000/0', 'manual Lot respected over the older one');
  v_slips := pg_temp.q($q$select count(*) from private.stock_slips$q$)::bigint;
  -- The manual Lot has 3 left: 4 is short even though the other Lot holds 5.
  perform pg_temp.expect_error(format($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000005', '4', %L)))$q$, v_l2), '22023', 'insufficient_stock');
  perform pg_temp.ok(pg_temp.lot_open(v_l1) = '5/5000/0' and pg_temp.lot_open(v_l2) = '3/6000/0' and pg_temp.q($q$select count(*) from private.stock_slips$q$)::bigint = v_slips, 'short manual Lot spilled nowhere');
  -- Auto order: 8 left in total, 9 is too much, 8 takes both Lots.
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000005', '9')))$q$, '22023', 'insufficient_stock');
  -- Lot checks: another product's Lot, an emptied Lot, a malformed id.
  perform pg_temp.expect_error(format($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000004', '1', %L)))$q$, v_l1), '22023', 'invalid_lot');
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(jsonb_build_object('product_id', '97300000-0000-4000-a000-000000000005', 'quantity', '1', 'lot_id', 'nope')))$q$, '22023', 'invalid_lot');
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000001', '1', pg_temp.q($z$select id from private.stock_lots where product_id = '97300000-0000-4000-a000-000000000001'$z$)::uuid)))$q$, '22023', 'invalid_lot');
  v_s := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000005', '8')));
  perform pg_temp.ok(pg_temp.slip_lines(v_s) = 'bill/5/5000/0, bill/3/6000/0', 'the rest of both Lots, older first, got ' || pg_temp.slip_lines(v_s));
  reset role;
end $$;

-- Validation: lines, quantity and decimals, products, Project, plot, note.
do $$ declare v_s uuid; v_cost bigint;
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  perform pg_temp.add_lot('97300000-0000-4000-a000-000000000008', '10', '10000');
  -- Decimals: D3 takes 3 places (opening Lot 10.000, 100.00 + 7.00), whole-number products refuse a fraction.
  v_s := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000006', '2.5')));
  perform pg_temp.ok(pg_temp.slip_lines(v_s) = 'opening/2.5/2500/175', 'D3 2.500 of 10.000 = 25.00 + 1.75, got ' || pg_temp.slip_lines(v_s));
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000006', '0.0005')))$q$, '22023', 'invalid_quantity');
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000008', '1.5')))$q$, '22023', 'invalid_quantity');
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000008', '0')))$q$, '22023', 'invalid_quantity');
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000008', '-1')))$q$, '22023', 'invalid_quantity');
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000008', 'abc')))$q$, '22023', 'invalid_quantity');
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(jsonb_build_object('product_id', '97300000-0000-4000-a000-000000000008')))$q$, '22023', 'invalid_quantity');
  -- Lines.
  perform pg_temp.expect_error($q$select pg_temp.issue('[]'::jsonb)$q$, '22023', 'invalid_issue_lines');
  perform pg_temp.expect_error($q$select pg_temp.issue('{}'::jsonb)$q$, '22023', 'invalid_issue_lines');
  perform pg_temp.expect_error($q$select pg_temp.issue(null)$q$, '22023', 'invalid_issue_lines');
  perform pg_temp.expect_error($q$select pg_temp.issue((select jsonb_agg(pg_temp.line('97300000-0000-4000-a000-000000000008', '1')) from generate_series(1, 101)))$q$, '22023', 'invalid_issue_lines');
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000008', '1'), pg_temp.line('97300000-0000-4000-a000-000000000008', '2')))$q$, '22023', 'duplicate_product');
  -- Inactive with no stock is simply short (ADR 0071); with stock it is issued (below, after the on-hand cases).
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000007', '1')))$q$, '22023', 'insufficient_stock');
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line(gen_random_uuid()::text, '1')))$q$, '22023', 'invalid_issue_product');
  -- Project and plot.
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000008', '1')), null, null, '97600000-0000-4000-a000-000000000003')$q$, '22023', 'project_cancelled');
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000008', '1')), null, null, gen_random_uuid()::text)$q$, '42501', 'project_unavailable');
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000008', '1')), '97700000-0000-4000-a000-000000000002')$q$, '22023', 'invalid_plot');
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000008', '1')), '97700000-0000-4000-a000-000000000003')$q$, '22023', 'invalid_plot');
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000008', '1')), gen_random_uuid()::text)$q$, '22023', 'invalid_plot');
  -- The Executive is refused a cancelled Project too (no late-post exception for an issue).
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000008', '1')), null, null, '97600000-0000-4000-a000-000000000003')$q$, '22023', 'project_cancelled');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  -- Note: 500 characters fine, 501 refused, blank is no note, trimmed.
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000008', '1')), null, repeat('x', 501))$q$, '22023', 'invalid_note');
  v_s := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000008', '1')), null, repeat('x', 500));
  perform pg_temp.ok(pg_temp.q(format($f$select length(note) from private.stock_slips where id = %L$f$, v_s)) = '500', '500-character note stored');
  v_s := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000008', '1')), null, '   ');
  perform pg_temp.ok(pg_temp.q(format($f$select (note is null)::text from private.stock_slips where id = %L$f$, v_s)) = 'true', 'blank note is no note');
  v_s := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000008', '1')), '97700000-0000-4000-a000-000000000001', '  สำหรับฐานราก  ');
  perform pg_temp.ok(pg_temp.q(format($f$select note from private.stock_slips where id = %L$f$, v_s)) = 'สำหรับฐานราก', 'note trimmed');
  -- The plot lands on the slip line and the cost row; the cost row is material_stock of this Project.
  perform pg_temp.ok(pg_temp.q(format($f$select count(*) from private.stock_slip_lines where slip_id = %L and plot_id = '97700000-0000-4000-a000-000000000001'$f$, v_s)) = '1', 'plot on the slip line');
  perform pg_temp.ok(pg_temp.q(format($f$select count(*) from private.stock_cost_rows cr join private.stock_slip_lines sl on sl.id = cr.slip_line_id
    where sl.slip_id = %L and cr.kind = 'material_stock' and cr.plot_id = '97700000-0000-4000-a000-000000000001' and cr.project_id = '97600000-0000-4000-a000-000000000001'$f$, v_s)) = '1', 'plot and Project on the cost row');
  reset role;
end $$;

-- Replay, cost rows equal slip lines, audit.
do $$ declare v_rid uuid := gen_random_uuid(); v_a jsonb; v_b jsonb; v_lines jsonb := jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000008', '1'));
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  v_a := public.stock_issue('97600000-0000-4000-a000-000000000001', null, 'replay', v_lines, v_rid);
  v_b := public.stock_issue('97600000-0000-4000-a000-000000000001', null, 'replay', v_lines, v_rid);
  perform pg_temp.ok(v_a = v_b and v_a ? 'number' and v_a ? 'id', 'replay returns the same slip');
  perform pg_temp.ok(pg_temp.q(format($f$select count(*) from private.stock_slips where id = %L$f$, v_a->>'id')) = '1', 'replay did not issue twice');
  perform pg_temp.expect_error(format($q$select public.stock_issue('97600000-0000-4000-a000-000000000001', null, 'other note', %L::jsonb, %L)$q$, v_lines, v_rid), '22023', 'request_conflict');
  reset role;
  perform pg_temp.ok(pg_temp.q($q$select count(*) from private.stock_slip_lines sl join private.stock_slips s on s.id = sl.slip_id where s.source = 'issue'$q$)
    = pg_temp.q($q$select count(*) from private.stock_cost_rows cr join private.stock_slip_lines sl on sl.id = cr.slip_line_id join private.stock_slips s on s.id = sl.slip_id where s.source = 'issue'$q$),
    'one cost row per issue slip line');
  perform pg_temp.ok(pg_temp.q($q$select count(*) from private.stock_cost_rows cr join private.stock_slip_lines sl on sl.id = cr.slip_line_id
    where sl.pre_vat_cents <> cr.pre_vat_cents or sl.vat_cents <> cr.vat_cents or cr.kind <> 'material_stock'$q$) = '0', 'cost rows equal their slip lines');
  perform pg_temp.ok(pg_temp.q(format($f$select count(*) from private.sales_events where action = 'stock.issue' and detail->>'entity' = 'slip' and detail->>'entity_id' = %L and detail->>'number' = %L$f$,
    v_a->>'id', v_a->>'number')) = '1', 'audit row for the issue');
  -- Conservation: each Lot's issued slip lines + what is open = what came in, on all three columns.
  perform pg_temp.ok(pg_temp.q($q$select count(*) from private.stock_lots lo
    where (lo.opening_line_id is null or lo.opening_line_id in (select ol.id from private.stock_opening_lines ol join private.stock_openings o on o.id = ol.opening_id where o.reversed_at is null))
    and (lo.quantity <> lo.open_qty + coalesce((select sum(quantity) from private.stock_slip_lines where lot_id = lo.id), 0)
    or lo.pre_vat_cents <> lo.open_pre_vat_cents + coalesce((select sum(pre_vat_cents) from private.stock_slip_lines where lot_id = lo.id), 0)
    or lo.vat_cents <> lo.open_vat_cents + coalesce((select sum(vat_cents) from private.stock_slip_lines where lot_id = lo.id), 0))$q$) = '0',
    'every Lot balances: open + issued = received');
end $$;

-- Reads: stock_on_hand, stock_open_lots, stock_slip, and cost hidden without stock.cost_view.
do $$ declare v_h jsonb; v_slip uuid; v_bill_slip jsonb; v_s jsonb; v_bill jsonb;
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000005');   -- view + cost_view
  v_h := public.stock_on_hand('Issue fx', true, null, null);
  -- In stock now: F1 (3), D3 (7.5), Z (before the replay and note issues: 10 less 5 = 5).
  perform pg_temp.ok(v_h->>'total_count' = '3', 'three products in stock, got ' || (v_h->>'total_count'));
  perform pg_temp.ok((select count(*) from jsonb_array_elements(v_h->'rows') r where r->>'name' = 'Issue fx F1' and r->>'qty' = '3.000' and r->>'lots' = '1'
    and r->>'value_pre_vat_cents' = '15000' and r->>'last_received_at' is not null) = 1, 'F1 row: qty 3, one Lot, 150.00');
  perform pg_temp.ok((select count(*) from jsonb_array_elements(v_h->'rows') r where r->>'name' = 'Issue fx D3' and r->>'qty' = '7.500' and r->>'value_pre_vat_cents' = '7500') = 1, 'D3 row: 7.5, 75.00');
  perform pg_temp.ok(v_h->>'total_value_pre_vat_cents' = pg_temp.q($q$select coalesce(sum(open_pre_vat_cents), 0) from private.stock_lots$q$), 'warehouse value is the sum of open pre-VAT');
  v_h := public.stock_on_hand('Issue fx', false, null, null);
  perform pg_temp.ok((select count(*) from jsonb_array_elements(v_h->'rows') r where r->>'name' in ('Issue fx M1', 'Issue fx M2', 'Issue fx M3', 'Issue fx F2') and r->>'qty' = '0.000') = 4, 'emptied products listed as out of stock');
  perform pg_temp.ok(not exists (select 1 from jsonb_array_elements(v_h->'rows') r where r->>'name' = 'Issue fx INACT'), 'inactive products are not listed');
  v_h := public.stock_on_hand('issue fx', null, 2, 0);
  perform pg_temp.ok(jsonb_array_length(v_h->'rows') = 2 and (v_h->>'total_count')::int >= 7, 'paging: two rows of a larger total');
  perform pg_temp.ok(v_h->'rows'->0->>'name' < v_h->'rows'->1->>'name', 'rows are ordered by name');
  perform pg_temp.ok(public.stock_on_hand('issue fx', null, 2, 2)->'rows'->0->>'name' > v_h->'rows'->1->>'name', 'the next page continues after the first');
  -- ADR 0071: a product deactivated while it holds stock stays on hand and can still be issued until it runs out.
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  perform pg_temp.run($q$update private.stock_products set is_active = true where id = '97300000-0000-4000-a000-000000000007'$q$);
  perform pg_temp.add_lot('97300000-0000-4000-a000-000000000007', '4', '1000');
  perform pg_temp.run($q$update private.stock_products set is_active = false where id = '97300000-0000-4000-a000-000000000007'$q$);
  v_h := public.stock_on_hand('Issue fx INACT', true, null, null);
  perform pg_temp.ok((select count(*) from jsonb_array_elements(v_h->'rows') r where r->>'qty' = '4.000' and r->>'is_active' = 'false') = 1, 'inactive product with stock is listed, flagged inactive');
  perform pg_temp.ok(v_h->>'total_value_pre_vat_cents' = pg_temp.q($q$select coalesce(sum(open_pre_vat_cents), 0) from private.stock_lots$q$), 'warehouse value includes inactive products');
  perform pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000007', '4')));
  v_h := public.stock_on_hand('Issue fx INACT', null, null, null);
  perform pg_temp.ok(jsonb_array_length(v_h->'rows') = 0, 'inactive product drops off once empty');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000005');
  -- Open Lots with cost: unit cost is open pre-VAT / open qty rounded (F1 B2: 150.00 / 3 = 50.00).
  perform pg_temp.ok((public.stock_open_lots('97300000-0000-4000-a000-000000000004')->0->>'unit_cost_pre_vat_cents') = '5000' and jsonb_array_length(public.stock_open_lots('97300000-0000-4000-a000-000000000004')) = 1,
    'open Lots of F1: one, 50.00 each');
  perform pg_temp.ok((public.stock_open_lots('97300000-0000-4000-a000-000000000004')->0->>'doc_number') is not null, 'the Lot carries its document number');

  -- No cost_view: values and unit costs absent, quantities still there.
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000004');
  v_h := public.stock_on_hand('Issue fx', true, null, null);
  perform pg_temp.ok(not (v_h ? 'total_value_pre_vat_cents') and not exists (select 1 from jsonb_array_elements(v_h->'rows') r where r ? 'value_pre_vat_cents') and v_h->>'total_count' = '3',
    'on-hand without cost_view has no value anywhere');
  perform pg_temp.ok(not exists (select 1 from jsonb_array_elements(public.stock_open_lots(null)) r where r ? 'unit_cost_pre_vat_cents'), 'open Lots without cost_view have no unit cost');
  reset role;
  v_slip := pg_temp.q($q$select s.id from private.stock_slips s join private.stock_slip_lines sl on sl.slip_id = s.id where s.source = 'issue' and sl.quantity = 2.5$q$)::uuid;
  set local role authenticated;
  v_s := public.stock_slip(v_slip);
  perform pg_temp.ok(not (v_s ? 'totals') and not exists (select 1 from jsonb_array_elements(v_s->'lines') l where l ? 'pre_vat_cents' or l ? 'vat_cents'), 'slip without cost_view has no amounts');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000005');
  v_s := public.stock_slip(v_slip);
  perform pg_temp.ok(v_s->'totals'->>'pre_vat_cents' = '2500' and v_s->'totals'->>'vat_cents' = '175' and v_s->>'source' = 'issue' and v_s->>'created_by_name' = 'Issue Full', 'slip totals and header with cost_view');
  perform pg_temp.ok(v_s->'lines'->0->>'product_name' = 'Issue fx D3' and v_s->'lines'->0->>'quantity' = '2.500' and v_s->'lines'->0->>'lot_doc_number' like 'BKP-OB%', 'slip line names the product and the opening number');
  perform pg_temp.ok(v_s->>'reversed_at' is null and v_s->>'bill_number' is null, 'issue slip is not reversed and has no bill');
  perform pg_temp.expect_error($q$select public.stock_slip(gen_random_uuid())$q$, '42501', 'slip_unavailable');
  -- A bill's auto slip opens on the same page, with the bill number and no issue plot.
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  v_bill := public.stock_save_bill_draft(null, null, jsonb_build_object('supplier_id', '97400000-0000-4000-a000-000000000001', 'supplier_bill_no', 'ISS-AUTO',
    'bill_date', pg_temp.today(), 'vat_mode', 'none', 'invoice_vat_cents', '0'),
    jsonb_build_array(jsonb_build_object('kind', 'material', 'product_id', '97300000-0000-4000-a000-000000000008', 'quantity', '2', 'unit_price_centi', '50000',
      'project_id', '97600000-0000-4000-a000-000000000001', 'plot_id', '97700000-0000-4000-a000-000000000001')), gen_random_uuid());
  perform public.stock_confirm_bill((v_bill->>'id')::uuid, (v_bill->>'version')::bigint, false, null, null, gen_random_uuid());
  v_bill_slip := public.stock_bill((v_bill->>'id')::uuid)->'effects'->'slips'->0;
  v_s := public.stock_slip((v_bill_slip->>'id')::uuid);
  perform pg_temp.ok(v_s->>'source' = 'bill' and v_s->>'bill_number' like 'BKP-PB%' and v_s->'lines'->0->>'lot_doc_number' = v_s->>'bill_number'
    and v_s->'lines'->0->>'plot_name' = 'Plot of P1' and v_s->'totals'->>'pre_vat_cents' = '1000', 'bill auto slip reads through stock_slip');
  reset role;
end $$;

-- Opening replace after an issue from its Lot: refused, with the old count and its Lots untouched.
do $$ declare v_state jsonb; v_r jsonb; v_in_force text; v_open numeric;
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  v_state := public.stock_opening_state();
  v_in_force := v_state->'confirmed'->>'id';
  v_r := public.stock_save_opening_draft(null, null, jsonb_build_array(
    jsonb_build_object('product_id', '97300000-0000-4000-a000-000000000004', 'quantity', '9', 'pre_vat_cents', '9000', 'vat_cents', '0')), gen_random_uuid());
  perform pg_temp.expect_error(format($q$select public.stock_confirm_opening(%L, %s, %L, 'recount again', gen_random_uuid())$q$, v_r->>'id', v_r->>'version', v_in_force), '22023', 'dependent_issues');
  reset role;
  select coalesce(sum(open_qty), 0) into v_open from private.stock_lots where product_id = '97300000-0000-4000-a000-000000000006' and source = 'opening';
  perform pg_temp.ok(v_open = 7.5, 'the refused replace left the opening Lots as they were, got ' || v_open);
  perform pg_temp.ok(pg_temp.q($q$select count(*) from private.stock_openings where state = 'confirmed' and reversed_at is null$q$) = '1', 'one count still in force');
end $$;

select 'PASS: Stock issue: privileges, permission, A1 money (33.33/33.34/33.33, 15.50 over 1,000, exact empty), FIFO (opening first at a tie, older first, spans Lots), manual Lot, over-issue, validation, Executive refused on a cancelled Project, replay, cost rows, audit, cost hidden without cost_view, on-hand paging, slip read, opening replace guard' as result;
rollback;

-- Disposable local PostgreSQL ONLY, after all migrations (supabase migration up on the local stack).
-- No remote execution. Fixtures and mutations roll back. Stock singletons and any existing bills/Lots are reset INSIDE the transaction only.
-- BKP Stock MVP B7: Executive reversals of an issue slip, a purchase bill and an opening count (contract §8).
-- This session does not load safeupdate (PostgREST sessions do), and concurrency needs two sessions:
-- scripts/stock-foundation.check.mts section 12 covers the PostgREST write paths and the concurrent double reversal.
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

-- More helpers. expect_detail also compares the error DETAIL and HINT (dependent_issues carries slip numbers and ids).
create function pg_temp.expect_detail(p_sql text, p_state text, p_message text, p_detail text, p_hint text)
returns void language plpgsql as $$
declare v_state text; v_message text; v_detail text; v_hint text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail, v_hint = pg_exception_hint;
    if v_state <> p_state or v_message <> p_message or v_detail is distinct from p_detail or v_hint is distinct from p_hint then
      raise exception 'Unexpected failure: [%] % detail=% hint=%, wanted [%] % detail=% hint=%', v_state, v_message, v_detail, v_hint, p_state, p_message, p_detail, p_hint;
    end if;
    return;
  end;
  raise exception 'Expected failure [%] % but operation succeeded: %', p_state, p_message, p_sql;
end $$;
-- A confirmed bill from jsonb lines (supplier fixture, today, no VAT); returns its id.
create function pg_temp.bill(p_lines jsonb, p_no text default null) returns uuid language plpgsql as $$
declare v_s jsonb;
begin
  v_s := public.stock_save_bill_draft(null, null, jsonb_build_object('supplier_id', '97400000-0000-4000-a000-000000000001',
    'supplier_bill_no', coalesce(p_no, 'REV-' || gen_random_uuid()::text), 'bill_date', pg_temp.today(), 'vat_mode', 'none', 'invoice_vat_cents', '0'), p_lines, gen_random_uuid());
  perform public.stock_confirm_bill((v_s->>'id')::uuid, (v_s->>'version')::bigint, false, null, null, gen_random_uuid());
  return (v_s->>'id')::uuid;
end $$;
-- Sum of cost rows 'pre/vat/count' for a bill.
create function pg_temp.bill_costs(p_bill uuid) returns text language sql as $$
  select pg_temp.q(format($f$select coalesce(sum(pre_vat_cents), 0) || '/' || coalesce(sum(vat_cents), 0) || '/' || count(*) from private.stock_cost_rows where bill_id = %L$f$, p_bill)) $$;
create function pg_temp.slip_costs(p_slip uuid) returns text language sql as $$
  select pg_temp.q(format($f$select coalesce(sum(cr.pre_vat_cents), 0) || '/' || coalesce(sum(cr.vat_cents), 0) || '/' || count(*)
    from private.stock_cost_rows cr join private.stock_slip_lines sl on sl.id = cr.slip_line_id where sl.slip_id = %L$f$, p_slip)) $$;

-- Privileges and shape of the new functions.
do $$ declare v_sig text;
begin
  foreach v_sig in array array['stock_reverse_issue(uuid,text,uuid)', 'stock_reverse_bill(uuid,text,uuid)', 'stock_reverse_opening(uuid,text,uuid)'] loop
    if has_function_privilege('anon', 'public.' || v_sig, 'EXECUTE') or has_function_privilege('public', 'public.' || v_sig, 'EXECUTE')
      or has_function_privilege('anon', 'private.' || v_sig, 'EXECUTE') or has_function_privilege('public', 'private.' || v_sig, 'EXECUTE') then
      raise exception '% must not be executable by anon or public', v_sig;
    end if;
    if not has_function_privilege('authenticated', 'public.' || v_sig, 'EXECUTE') or not has_function_privilege('authenticated', 'private.' || v_sig, 'EXECUTE') then
      raise exception '% must be executable by authenticated', v_sig;
    end if;
  end loop;
  if has_function_privilege('authenticated', 'private.stock_refuse_dependent_issues(uuid[])', 'EXECUTE') then raise exception 'the dependent-issues helper is internal'; end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
    and p.proname in ('stock_reverse_issue', 'stock_reverse_bill', 'stock_reverse_opening') and p.prosecdef) then
    raise exception 'Public wrappers must be security invoker';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private'
    and p.proname in ('stock_reverse_issue', 'stock_reverse_bill', 'stock_reverse_opening') and p.prosecdef group by 1 having count(*) = 3) then
    raise exception 'Private functions must be security definer';
  end if;
end $$;
do $$ begin
  set local role anon;
  perform pg_temp.expect_error($q$select public.stock_reverse_issue(gen_random_uuid(), 'x', gen_random_uuid())$q$, '42501');
  perform pg_temp.expect_error($q$select public.stock_reverse_bill(gen_random_uuid(), 'x', gen_random_uuid())$q$, '42501');
  perform pg_temp.expect_error($q$select public.stock_reverse_opening(gen_random_uuid(), 'x', gen_random_uuid())$q$, '42501');
  reset role;
end $$;

-- Fixtures: a sixth Lot source (M1 100.00 + 7.00 over 3 pieces), a bill with every line kind, and an issue to draw on it.
-- Non-Executives (sale, staff with every grant) are refused on all three, unknown ids and bad reasons are refused for the Executive.
do $$ declare v_lot uuid; v_slip uuid; v_sql text; v_opening uuid;
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  v_lot := pg_temp.add_lot('97300000-0000-4000-a000-000000000001', '3', '333333', null, 'added', '700');
  v_slip := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000001', '1')));
  perform pg_temp.ok((public.stock_slip(v_slip)->>'can_reverse')::boolean = false, 'a non-Executive sees no reverse button on an issue slip');
  v_opening := pg_temp.q($q$select id from private.stock_openings where state = 'confirmed' and reversed_at is null$q$)::uuid;
  foreach v_sql in array array[
    format($q$select public.stock_reverse_issue(%L, 'x', gen_random_uuid())$q$, v_slip),
    format($q$select public.stock_reverse_bill(%L, 'x', gen_random_uuid())$q$, pg_temp.q(format($f$select bl.bill_id from private.stock_bill_lines bl join private.stock_lots lo on lo.bill_line_id = bl.id where lo.id = %L$f$, v_lot))),
    format($q$select public.stock_reverse_opening(%L, 'x', gen_random_uuid())$q$, v_opening)] loop
    perform pg_temp.expect_error(v_sql, '42501', 'executive_required');
  end loop;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000001');
  perform pg_temp.expect_error(format($q$select public.stock_reverse_issue(%L, 'x', gen_random_uuid())$q$, v_slip), '42501', 'executive_required');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  perform pg_temp.ok((public.stock_slip(v_slip)->>'can_reverse')::boolean, 'the Executive sees the reverse button on an issue slip');
  perform pg_temp.expect_error($q$select public.stock_reverse_issue(gen_random_uuid(), 'x', gen_random_uuid())$q$, '42501', 'slip_unavailable');
  perform pg_temp.expect_error($q$select public.stock_reverse_bill(gen_random_uuid(), 'x', gen_random_uuid())$q$, '42501', 'bill_unavailable');
  perform pg_temp.expect_error($q$select public.stock_reverse_opening(gen_random_uuid(), 'x', gen_random_uuid())$q$, '42501', 'opening_unavailable');
  foreach v_sql in array array['null', '''   ''', format('''%s''', repeat('x', 501))] loop
    perform pg_temp.expect_error(format($q$select public.stock_reverse_issue(%L, %s, gen_random_uuid())$q$, v_slip, v_sql), '22023', 'invalid_reason');
  end loop;
  reset role;
  perform pg_temp.ok(pg_temp.q(format($q$select reversed_at is null from private.stock_slips where id = %L$q$, v_slip)) = 'true', 'refused reversals changed nothing');
end $$;

-- A1: three issues of one 100.00 Lot cost 33.33, 33.34, 33.33. Reversing them in any order adds the exact cents back (contract §7), replay-safe.
do $$ declare v_lot uuid; v_s1 uuid; v_s2 uuid; v_s3 uuid; v_req uuid := gen_random_uuid(); v_r jsonb;
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  v_lot := pg_temp.add_lot('97300000-0000-4000-a000-000000000002', '3', '333333', null, 'added', '700');
  perform pg_temp.ok(pg_temp.lot_open(v_lot) = '3/10000/700', 'M2 Lot is 100.00 + 7.00');
  v_s1 := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000002', '1')));
  perform pg_temp.ok(pg_temp.lot_open(v_lot) = '2/6667/467', 'after one issue: 2 pieces, 66.67 + 4.67, got ' || pg_temp.lot_open(v_lot));
  -- Reverse the first issue straight away: the Lot is exactly 100.00 + 7.00 again, and its two cost rows cancel.
  v_r := public.stock_reverse_issue(v_s1, '  wrong project  ', v_req);
  perform pg_temp.ok(v_r->>'id' = v_s1::text and v_r->>'number' is not null, 'reversal returns id and number');
  perform pg_temp.ok(pg_temp.lot_open(v_lot) = '3/10000/700', 'reversed issue restores the Lot exactly, got ' || pg_temp.lot_open(v_lot));
  perform pg_temp.ok(public.stock_reverse_issue(v_s1, '  wrong project  ', v_req) = v_r, 'replay returns the same result');
  perform pg_temp.expect_error(format($q$select public.stock_reverse_issue(%L, 'again', gen_random_uuid())$q$, v_s1), '22023', 'already_reversed');
  perform pg_temp.expect_error(format($q$select public.stock_reverse_issue(%L, 'other', %L)$q$, v_s1, v_req), '22023', 'request_conflict');
  perform pg_temp.ok(pg_temp.slip_costs(v_s1) = '0/0/2', 'the slip''s cost rows net to zero (original + negation), got ' || pg_temp.slip_costs(v_s1));
  perform pg_temp.ok(pg_temp.q(format($q$select reversal_reason || '/' || (reversed_by = '97000000-0000-4000-a000-000000000002')::text from private.stock_slips where id = %L$q$, v_s1)) = 'wrong project/true', 'reason trimmed, actor stored');
  perform pg_temp.ok(pg_temp.q(format($q$select count(*) from private.stock_cost_rows where reverses_id in (select id from private.stock_cost_rows where slip_line_id in (select id from private.stock_slip_lines where slip_id = %L))$q$, v_s1)) = '1', 'one negative row per original');
  perform pg_temp.ok(pg_temp.q(format($q$select count(*) from private.sales_events where action = 'stock.issue.reverse' and detail->>'entity_id' = %L and detail->>'reason' = 'wrong project'$q$, v_s1)) = '1', 'one audit row');
  perform pg_temp.ok((public.stock_slip(v_s1)->>'can_reverse')::boolean = false and public.stock_slip(v_s1)->>'reversed_at' is not null
    and public.stock_slip(v_s1)->>'reversed_by_name' = 'Issue Executive' and public.stock_slip(v_s1)->>'reversal_reason' = 'wrong project', 'slip read shows the reversal');
  -- All three issues out (33.33, 33.34, 33.33), then reversed in the order 2, 1, 3.
  v_s1 := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000002', '1')));
  v_s2 := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000002', '1')));
  v_s3 := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000002', '1')));
  perform pg_temp.ok(pg_temp.lot_open(v_lot) = '0/0/0', 'Lot empty');
  perform public.stock_reverse_issue(v_s2, 'r2', gen_random_uuid());
  perform pg_temp.ok(pg_temp.lot_open(v_lot) = '1/3334/234', 'the middle issue gives back 33.34 + 2.34, got ' || pg_temp.lot_open(v_lot));
  perform public.stock_reverse_issue(v_s1, 'r1', gen_random_uuid());
  perform pg_temp.ok(pg_temp.lot_open(v_lot) = '2/6667/467', 'then 33.33 + 2.33, got ' || pg_temp.lot_open(v_lot));
  perform public.stock_reverse_issue(v_s3, 'r3', gen_random_uuid());
  perform pg_temp.ok(pg_temp.lot_open(v_lot) = '3/10000/700', 'all reversed: exactly the Lot totals, got ' || pg_temp.lot_open(v_lot));
  reset role;
  perform pg_temp.ok(pg_temp.q(format($q$select coalesce(sum(cr.pre_vat_cents), 0) || '/' || coalesce(sum(cr.vat_cents), 0) from private.stock_cost_rows cr join private.stock_slip_lines sl on sl.id = cr.slip_line_id
    where sl.product_id = '97300000-0000-4000-a000-000000000002'$q$)) = '0/0', 'every issue of the product nets to zero');
end $$;

-- G1 across Lots: one slip line set spanning an older 40.00 Lot and a newer 50.00 Lot gives each Lot back exactly what it took.
do $$ declare v_old uuid; v_new uuid; v_s uuid;
begin
  insert into private.stock_products (id, name, unit_id, qty_decimals, is_active, created_by) values
   ('97300000-0000-4000-a000-000000000009', 'Issue fx SPAN', '97200000-0000-4000-a000-000000000001', 0, true, '97000000-0000-4000-a000-000000000002');
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  v_old := pg_temp.add_lot('97300000-0000-4000-a000-000000000009', '2', '400000', (now() - interval '2 days')::text, 'added', '560');
  v_new := pg_temp.add_lot('97300000-0000-4000-a000-000000000009', '3', '500000', null, 'added', '1050');
  v_s := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000009', '3')));
  perform pg_temp.ok(pg_temp.slip_lines(v_s) = 'bill/2/8000/560, bill/1/5000/350', 'the issue spans the older Lot then the newer one, got ' || pg_temp.slip_lines(v_s));
  perform pg_temp.ok(pg_temp.lot_open(v_old) = '0/0/0' and pg_temp.lot_open(v_new) = '2/10000/700', 'both Lots drawn down');
  perform public.stock_reverse_issue(v_s, 'span', gen_random_uuid());
  perform pg_temp.ok(pg_temp.lot_open(v_old) = '2/8000/560' and pg_temp.lot_open(v_new) = '3/15000/1050',
    'reversal gives each Lot back exactly what it took, got ' || pg_temp.lot_open(v_old) || ' and ' || pg_temp.lot_open(v_new));
  perform pg_temp.ok(pg_temp.slip_costs(v_s) = '0/0/4', 'both slip lines'' cost rows net to zero, got ' || pg_temp.slip_costs(v_s));
  reset role;
end $$;

-- A reversed issue frees the stock for a new issue; a Lot cannot be pushed above its totals (data that says otherwise raises, nothing changes).
do $$ declare v_lot uuid; v_s uuid;
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  v_lot := pg_temp.add_lot('97300000-0000-4000-a000-000000000003', '2', '500000', null);
  v_s := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000003', '2')));
  perform pg_temp.expect_error($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000003', '1')))$q$, '22023', 'insufficient_stock');
  perform public.stock_reverse_issue(v_s, 'back', gen_random_uuid());
  perform pg_temp.ok(pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000003', '2'))) is not null, 'the reversed quantity can be issued again');
  reset role;
  -- Corrupt on purpose (inside the rolled-back transaction): a slip line whose Lot is already full.
  perform pg_temp.run(format($f$update private.stock_lots set open_qty = quantity, open_pre_vat_cents = pre_vat_cents, open_vat_cents = vat_cents where id = %L$f$, v_lot));
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  perform pg_temp.expect_error(format($q$select public.stock_reverse_issue(%L, 'overflow', gen_random_uuid())$q$,
    pg_temp.q($q$select id from private.stock_slips where source = 'issue' and reversed_at is null order by created_at desc, number desc limit 1$q$)), '22023', 'reversal_exceeds_lot');
  reset role;
end $$;

-- Bill reversal. One bill with a warehouse Lot, a Project Lot (auto slip), an expense and a discount line.
do $$ declare v_bill uuid; v_s jsonb; v_slip uuid; v_auto uuid; v_lot uuid; v_cat text; v_no text := 'REV-DUP-' || gen_random_uuid()::text; v_bill2 uuid; v_draft jsonb; v_slip_no text;
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  v_cat := pg_temp.q($q$select id from private.stock_expense_categories where label = 'ค่าขนส่ง'$q$);
  v_bill := pg_temp.bill(jsonb_build_array(
    jsonb_build_object('kind', 'material', 'product_id', '97300000-0000-4000-a000-000000000004', 'quantity', '4', 'unit_price_centi', '200000'),
    jsonb_build_object('kind', 'material', 'product_id', '97300000-0000-4000-a000-000000000005', 'quantity', '2', 'unit_price_centi', '150000', 'project_id', '97600000-0000-4000-a000-000000000001'),
    jsonb_build_object('kind', 'expense', 'expense_category_id', v_cat, 'quantity', '1', 'unit_price_centi', '100000'),
    jsonb_build_object('kind', 'discount', 'discount_cents', '500')), v_no);
  perform pg_temp.ok(pg_temp.bill_costs(v_bill) like '%/%/3', 'the bill has 3 cost rows (Project material, expense, discount), got ' || pg_temp.bill_costs(v_bill));
  v_auto := pg_temp.q(format($q$select id from private.stock_slips where bill_id = %L$q$, v_bill))::uuid;
  perform pg_temp.ok((public.stock_slip(v_auto)->>'can_reverse')::boolean = false, 'an auto slip shows no reverse button');
  perform pg_temp.expect_error(format($q$select public.stock_reverse_issue(%L, 'x', gen_random_uuid())$q$, v_auto), '22023', 'auto_slip_with_bill');
  perform pg_temp.ok((public.stock_bill(v_bill)->>'can_reverse')::boolean, 'Executive can reverse a confirmed bill');
  -- A warehouse issue draws on the bill's warehouse Lot: the bill cannot be reversed until that slip is.
  v_lot := pg_temp.q(format($q$select lo.id from private.stock_lots lo join private.stock_bill_lines bl on bl.id = lo.bill_line_id where bl.bill_id = %L and bl.project_id is null and bl.kind = 'material'$q$, v_bill))::uuid;
  v_slip := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000004', '1', v_lot))); -- manual Lot: FIFO would take the opening Lot first
  v_slip_no := pg_temp.q(format($q$select number from private.stock_slips where id = %L$q$, v_slip));
  perform pg_temp.expect_detail(format($q$select public.stock_reverse_bill(%L, 'wrong bill', gen_random_uuid())$q$, v_bill), '22023', 'dependent_issues', v_slip_no, v_slip::text);
  perform pg_temp.ok(pg_temp.q(format($q$select reversed_at is null from private.stock_bills where id = %L$q$, v_bill)) = 'true', 'refused: bill untouched');
  perform pg_temp.ok(pg_temp.bill_costs(v_bill) like '%/%/3', 'refused: no cost row added');
  perform public.stock_reverse_issue(v_slip, 'free the lot', gen_random_uuid());
  -- Reverse the bill.
  v_s := public.stock_reverse_bill(v_bill, 'keyed on the wrong supplier', gen_random_uuid());
  perform pg_temp.ok((v_s->>'id')::uuid = v_bill, 'bill reversal returns the bill');
  perform pg_temp.ok(pg_temp.bill_costs(v_bill) like '0/0/6', 'the bill''s cost rows net to zero over 6 rows, got ' || pg_temp.bill_costs(v_bill));
  perform pg_temp.ok(pg_temp.q(format($q$select count(*) filter (where reverses_id is null) || '/' || count(distinct reverses_id) || '/' || count(*) filter (where reverses_id is not null)
    from private.stock_cost_rows where bill_id = %L$q$, v_bill)) = '3/3/3', 'each original row is negated exactly once');
  perform pg_temp.ok(pg_temp.q(format($q$select count(*) from private.stock_cost_rows n join private.stock_cost_rows o on o.id = n.reverses_id
    where n.bill_id = %L and (n.pre_vat_cents <> -o.pre_vat_cents or n.vat_cents <> -o.vat_cents or n.project_id is distinct from o.project_id or n.kind <> o.kind
      or n.slip_line_id is distinct from o.slip_line_id or n.bill_line_id is distinct from o.bill_line_id)$q$, v_bill)) = '0', 'negative rows copy everything but the sign');
  perform pg_temp.ok(pg_temp.q(format($q$select count(*) from private.stock_lots lo join private.stock_bill_lines bl on bl.id = lo.bill_line_id
    where bl.bill_id = %L and (open_qty <> 0 or open_pre_vat_cents <> 0 or open_vat_cents <> 0)$q$, v_bill)) = '0', 'Lots of the bill are 0');
  perform pg_temp.ok(pg_temp.q(format($q$select count(*) from private.stock_slips where bill_id = %L and reversed_at is not null and reversal_reason = 'keyed on the wrong supplier'$q$, v_bill)) = '1', 'auto slip reversed with the bill and the same reason');
  perform pg_temp.ok(public.stock_slip(v_auto)->>'reversed_at' is not null, 'auto slip reads as reversed');
  perform pg_temp.ok(public.stock_bill(v_bill)->>'state' = 'reversed' and (public.stock_bill(v_bill)->>'can_reverse')::boolean = false
    and public.stock_bill(v_bill)->>'reversal_reason' = 'keyed on the wrong supplier' and public.stock_bill(v_bill)->>'reversed_by_name' = 'Issue Executive', 'bill read shows the reversal');
  perform pg_temp.ok((select b->>'state' from jsonb_array_elements(public.stock_bills(null, null, null)->'bills') b where b->>'id' = v_bill::text) = 'reversed'
    and (select b->>'reversed_at' from jsonb_array_elements(public.stock_bills(null, null, null)->'bills') b where b->>'id' = v_bill::text) is not null, 'bill list shows it reversed');
  perform pg_temp.expect_error(format($q$select public.stock_reverse_bill(%L, 'again', gen_random_uuid())$q$, v_bill), '22023', 'already_reversed');
  -- No attach on a reversed bill (B5b), and on-hand no longer counts its goods.
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  perform pg_temp.expect_error(format($q$select public.stock_attach_bill_file(%L, %L, gen_random_uuid())$q$, v_bill, v_bill || '/bill/' || gen_random_uuid() || '.png'), '22023', 'bill_reversed');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  -- The same supplier bill number confirms again without a duplicate warning (B5a ignores reversed bills).
  perform pg_temp.ok(jsonb_array_length(public.stock_check_duplicate('97400000-0000-4000-a000-000000000001', v_no)) = 0, 'no duplicate warning for the reversed bill');
  v_bill2 := pg_temp.bill(jsonb_build_array(jsonb_build_object('kind', 'material', 'product_id', '97300000-0000-4000-a000-000000000004', 'quantity', '1', 'unit_price_centi', '200000')), v_no);
  perform pg_temp.ok(pg_temp.q(format($q$select duplicate_acknowledged::text || '/' || state from private.stock_bills where id = %L$q$, v_bill2)) = 'false/confirmed', 'the same number confirmed again with no acknowledgement');
  -- A draft cannot be reversed.
  v_draft := public.stock_save_bill_draft(null, null, jsonb_build_object('supplier_id', '97400000-0000-4000-a000-000000000001', 'supplier_bill_no', 'REV-DRAFT-' || gen_random_uuid()::text,
    'bill_date', pg_temp.today(), 'vat_mode', 'none', 'invoice_vat_cents', '0'),
    jsonb_build_array(jsonb_build_object('kind', 'material', 'product_id', '97300000-0000-4000-a000-000000000004', 'quantity', '1', 'unit_price_centi', '1000')), gen_random_uuid());
  perform pg_temp.expect_error(format($q$select public.stock_reverse_bill(%L, 'x', gen_random_uuid())$q$, v_draft->>'id'), '22023', 'bill_not_confirmed');
  reset role;
end $$;

-- A bill dated before cut-over: the excluded warehouse line has no Lot and no cost row; the rest reverses cleanly.
do $$ declare v_s jsonb; v_bill uuid;
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  v_s := public.stock_save_bill_draft(null, null, jsonb_build_object('supplier_id', '97400000-0000-4000-a000-000000000001', 'supplier_bill_no', 'REV-OLD-' || gen_random_uuid()::text,
    'bill_date', '2026-10-15', 'vat_mode', 'none', 'invoice_vat_cents', '0'),
    jsonb_build_array(jsonb_build_object('kind', 'material', 'product_id', '97300000-0000-4000-a000-000000000004', 'quantity', '1', 'unit_price_centi', '100000'),
      jsonb_build_object('kind', 'material', 'product_id', '97300000-0000-4000-a000-000000000005', 'quantity', '1', 'unit_price_centi', '100000', 'project_id', '97600000-0000-4000-a000-000000000001')), gen_random_uuid());
  v_bill := (v_s->>'id')::uuid;
  perform public.stock_confirm_bill(v_bill, (v_s->>'version')::bigint, false, null, null, gen_random_uuid());
  perform pg_temp.ok(pg_temp.bill_costs(v_bill) like '%/%/1', 'only the Project line posted');
  perform public.stock_reverse_bill(v_bill, 'pre-cutover bill', gen_random_uuid());
  perform pg_temp.ok(pg_temp.bill_costs(v_bill) like '0/0/2', 'net zero, got ' || pg_temp.bill_costs(v_bill));
  reset role;
end $$;

-- Cancelled Project: its issue and its bill can still be reversed (contract §8.2).
do $$ declare v_p uuid := '97600000-0000-4000-a000-000000000004'; v_slip uuid; v_bill uuid; v_lot uuid;
begin
  insert into public.projects (id, code, brand, origin, site_name, created_by, create_request_id) values
    (v_p, private.walkin_next_project_code('BKP'), 'BAAN_KUNAPAP', 'stock', 'Issue P4 to be cancelled', '97000000-0000-4000-a000-000000000002', gen_random_uuid());
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  v_lot := pg_temp.add_lot('97300000-0000-4000-a000-000000000001', '2', '500000', null);
  v_slip := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000001', '1')), null, null, v_p::text);
  v_bill := pg_temp.bill(jsonb_build_array(jsonb_build_object('kind', 'material', 'product_id', '97300000-0000-4000-a000-000000000005', 'quantity', '1', 'unit_price_centi', '100000', 'project_id', v_p)));
  reset role;
  perform pg_temp.run(format($f$update public.projects set status = 'cancelled', cancelled_at = now(), cancelled_by = '97000000-0000-4000-a000-000000000002',
    cancel_request_id = gen_random_uuid(), cancel_reason = 'fixture' where id = %L$f$, v_p));
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  perform pg_temp.expect_error(format($q$select pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000001', '1')), null, null, %L)$q$, v_p::text), '22023', 'project_cancelled');
  perform public.stock_reverse_issue(v_slip, 'cancelled project', gen_random_uuid());
  perform public.stock_reverse_bill(v_bill, 'cancelled project', gen_random_uuid());
  perform pg_temp.ok(pg_temp.slip_costs(v_slip) = '0/0/2' and pg_temp.bill_costs(v_bill) like '0/0/2', 'both net to zero on a cancelled Project');
  reset role;
end $$;

-- Opening count. The fixture count is in force (F1 5 pieces, D3 10.000). An issue from its Lots blocks the reversal; after the issue is reversed the count goes,
-- bills stop, the cut-over stays locked, and a new count can be confirmed.
do $$ declare v_open uuid; v_slip uuid; v_slip_no text; v_s jsonb; v_draft jsonb; v_state jsonb; v_new uuid;
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  v_state := public.stock_opening_state();
  v_open := (v_state->'confirmed'->>'id')::uuid;
  perform pg_temp.ok((v_state->'confirmed'->>'can_reverse')::boolean and v_state->'last_reversed' = 'null'::jsonb, 'in-force count can be reversed; nothing reversed yet');
  v_slip := pg_temp.issue(jsonb_build_array(pg_temp.line('97300000-0000-4000-a000-000000000004', '2')));
  v_slip_no := pg_temp.q(format($q$select number from private.stock_slips where id = %L$q$, v_slip));
  perform pg_temp.expect_detail(format($q$select public.stock_reverse_opening(%L, 'recount', gen_random_uuid())$q$, v_open), '22023', 'dependent_issues', v_slip_no, v_slip::text);
  perform pg_temp.ok(pg_temp.q($q$select opening_confirmed_at is not null from private.stock_settings$q$) = 'true', 'refused: still confirmed');
  perform public.stock_reverse_issue(v_slip, 'issued by mistake', gen_random_uuid());
  v_s := public.stock_reverse_opening(v_open, 'counted wrong', gen_random_uuid());
  perform pg_temp.ok((v_s->>'id')::uuid = v_open and v_s->>'number' is not null, 'opening reversal returns id and number');
  perform pg_temp.ok(pg_temp.q($q$select (opening_confirmed_at is null)::text || '/' || (cutover_locked_at is not null)::text from private.stock_settings$q$) = 'true/true', 'opening_confirmed_at cleared, cutover_locked_at kept');
  perform pg_temp.ok(pg_temp.q(format($q$select count(*) from private.stock_lots where opening_line_id in (select id from private.stock_opening_lines where opening_id = %L)
    and (open_qty <> 0 or open_pre_vat_cents <> 0 or open_vat_cents <> 0)$q$, v_open)) = '0', 'the count''s Lots are 0');
  v_state := public.stock_opening_state();
  perform pg_temp.ok(v_state->'confirmed' = 'null'::jsonb and v_state->'last_reversed'->>'id' = v_open::text and v_state->'last_reversed'->>'reversal_reason' = 'counted wrong'
    and v_state->'last_reversed'->>'reversed_by_name' = 'Issue Executive' and (v_state->'last_reversed'->>'can_reverse')::boolean = false, 'state shows the reversed count');
  perform pg_temp.expect_error(format($q$select public.stock_reverse_opening(%L, 'again', gen_random_uuid())$q$, v_open), '22023', 'already_reversed');
  -- Bills refused until a count is confirmed again; settings.cutover_date cannot move (locked).
  v_draft := public.stock_save_bill_draft(null, null, jsonb_build_object('supplier_id', '97400000-0000-4000-a000-000000000001', 'supplier_bill_no', 'REV-NOOPEN-' || gen_random_uuid()::text,
    'bill_date', pg_temp.today(), 'vat_mode', 'none', 'invoice_vat_cents', '0'),
    jsonb_build_array(jsonb_build_object('kind', 'material', 'product_id', '97300000-0000-4000-a000-000000000004', 'quantity', '1', 'unit_price_centi', '1000')), gen_random_uuid());
  perform pg_temp.expect_error(format($q$select public.stock_confirm_bill(%L, 1, false, null, null, gen_random_uuid())$q$, v_draft->>'id'), '22023', 'opening_required');
  perform pg_temp.expect_error(format($q$select public.stock_set_cutover('2026-11-02', %s, gen_random_uuid())$q$, pg_temp.q($q$select version from private.stock_settings$q$)), '22023');
  -- A draft count cannot be reversed; a new count confirms (no replacement needed: none is in force).
  v_draft := public.stock_save_opening_draft(null, null, jsonb_build_array(
    jsonb_build_object('product_id', '97300000-0000-4000-a000-000000000004', 'quantity', '3', 'pre_vat_cents', '3000', 'vat_cents', '0')), gen_random_uuid());
  perform pg_temp.expect_error(format($q$select public.stock_reverse_opening(%L, 'x', gen_random_uuid())$q$, v_draft->>'id'), '22023', 'opening_not_confirmed');
  v_s := public.stock_confirm_opening((v_draft->>'id')::uuid, (v_draft->>'version')::bigint, null, null, gen_random_uuid());
  v_new := (v_s->>'id')::uuid;
  perform pg_temp.ok(pg_temp.q($q$select (opening_confirmed_at is not null)::text from private.stock_settings$q$) = 'true', 'a new count confirms again');
  perform pg_temp.ok(pg_temp.q(format($q$select open_qty::text from private.stock_lots where opening_line_id in (select id from private.stock_opening_lines where opening_id = %L)$q$, v_new)) = '3.000', 'new count Lot open');
  -- A second reversal while another count stays confirmed is impossible (one in force), but the replace path still works: reversing the new count clears the flag again.
  perform public.stock_reverse_opening(v_new, 'second reversal', gen_random_uuid());
  perform pg_temp.ok(pg_temp.q($q$select (opening_confirmed_at is null)::text from private.stock_settings$q$) = 'true', 'the only count reversed again: flag cleared again');
  reset role;
end $$;

select 'PASS: Stock reversals: privileges, Executive-only, reason, replay, A1 exact restore, auto slip refused, bill (every cost row negated once, net 0, dependent_issues with slip numbers, same number confirms again, no attach), opening (dependent_issues, flag cleared, cut-over kept, new count), cancelled Project';
rollback;

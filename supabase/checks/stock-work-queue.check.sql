-- Disposable local PostgreSQL ONLY, after all migrations (supabase migration up on the local stack).
-- No remote execution. Fixtures and mutations roll back. Stock singletons and any existing bills/Lots are reset INSIDE the transaction only.
-- BKP Stock MVP B9 (ADR 0072): stock_work_queue() lists warehouse Lots from confirmed, non-reversed bills older than 14 days. Executive only, read only.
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

create function pg_temp.line(p_product text, p_qty text, p_lot uuid default null) returns jsonb language sql as $$
  select jsonb_build_object('product_id', p_product, 'quantity', p_qty) || case when p_lot is null then '{}'::jsonb else jsonb_build_object('lot_id', p_lot) end $$;
-- Issue to P1: returns the slip id.
create function pg_temp.issue(p_lines jsonb, p_plot text default null, p_note text default null, p_project text default '97600000-0000-4000-a000-000000000001') returns uuid language sql as $$
  select (public.stock_issue(p_project::uuid, p_plot::uuid, p_note, p_lines, gen_random_uuid())->>'id')::uuid $$;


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

-- Grants and the confirmed opening (cut-over 2026-11-01): F1 5 x 10.00 (an opening Lot is never queued).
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

-- A confirmed bill with one material line to the warehouse (or to P1), back-dated p_days. Returns the bill id.
create function pg_temp.bill(p_product text, p_qty text, p_days integer, p_project text default null) returns uuid language plpgsql as $$
declare v_s jsonb;
begin
  v_s := public.stock_save_bill_draft(null, null, jsonb_build_object('supplier_id', '97400000-0000-4000-a000-000000000001',
    'supplier_bill_no', 'WQ-' || gen_random_uuid()::text, 'bill_date', pg_temp.today(), 'vat_mode', 'none', 'invoice_vat_cents', '0'),
    jsonb_build_array(jsonb_build_object('kind', 'material', 'product_id', p_product, 'quantity', p_qty, 'unit_price_centi', '1000')
      || case when p_project is null then '{}'::jsonb else jsonb_build_object('project_id', p_project) end), gen_random_uuid());
  perform public.stock_confirm_bill((v_s->>'id')::uuid, (v_s->>'version')::bigint, false, null, null, gen_random_uuid());
  perform pg_temp.run(format($f$update private.stock_bills set confirmed_at = now() - make_interval(days => %s, hours => 1) where id = %L$f$, p_days, v_s->>'id'));
  return (v_s->>'id')::uuid;
end $$;
create function pg_temp.lot_of(p_bill uuid) returns uuid language sql as $$
  select pg_temp.q(format($f$select lo.id from private.stock_lots lo join private.stock_bill_lines bl on bl.id = lo.bill_line_id where bl.bill_id = %L$f$, p_bill))::uuid $$;
create function pg_temp.queue() returns jsonb language sql as $$ select public.stock_work_queue() $$;
create function pg_temp.ids(p_q jsonb) returns text language sql as $$
  select coalesce(string_agg(b->>'id', ',' order by o), '') from jsonb_array_elements(p_q->'bills') with ordinality t(b, o) $$;

do $$
declare
  v_a uuid; v_b uuid; v_c uuid; v_d uuid; v_e uuid; v_f uuid; v_q jsonb; v_b0 jsonb; v_i integer;
  v_m1 text := '97300000-0000-4000-a000-000000000001'; v_m2 text := '97300000-0000-4000-a000-000000000002'; v_m3 text := '97300000-0000-4000-a000-000000000003';
begin
  -- Privileges and Executive only.
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  perform pg_temp.ok(pg_temp.queue() = '{"total_bills":0,"bills":[]}'::jsonb, 'empty queue shape: ' || pg_temp.queue()::text);
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  perform pg_temp.expect_error('select public.stock_work_queue()', '42501', 'executive_required');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000001');
  perform pg_temp.expect_error('select public.stock_work_queue()', '42501', 'sales_permission_denied');
  reset role; set local role anon;
  perform pg_temp.expect_error('select public.stock_work_queue()', '42501');
  reset role; set local role authenticated;

  -- Fixtures (Executive confirms). Back-dated in the same transaction.
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  v_a := pg_temp.bill(v_m1, '10', 15);                                       -- listed
  v_b := pg_temp.bill(v_m2, '7', 13);                                        -- too young
  v_c := pg_temp.bill(v_m3, '5', 20, '97600000-0000-4000-a000-000000000001'); -- Project destination: auto slip empties it
  v_d := pg_temp.bill(v_m1, '4', 16);                                        -- fully issued below
  v_e := pg_temp.bill(v_m2, '6', 18);                                        -- partly issued below
  v_f := pg_temp.bill(v_m3, '3', 25);                                        -- reversed below
  perform pg_temp.issue(jsonb_build_array(pg_temp.line(v_m1, '4', pg_temp.lot_of(v_d))));
  perform pg_temp.issue(jsonb_build_array(pg_temp.line(v_m2, '2', pg_temp.lot_of(v_e))));
  perform public.stock_reverse_bill(v_f, 'work queue check', gen_random_uuid());
  -- The reversal may re-stamp nothing, but keep its age explicit.
  perform pg_temp.ok(pg_temp.q(format($f$select reversed_at is not null from private.stock_bills where id = %L$f$, v_f)) = 'true', 'F reversed');

  v_q := pg_temp.queue();
  perform pg_temp.ok((v_q->>'total_bills')::int = 2, 'total 2 (A and E only): ' || v_q::text);
  perform pg_temp.ok(pg_temp.ids(v_q) = v_e || ',' || v_a, 'oldest first E (18d) then A (15d): ' || v_q::text);
  v_b0 := v_q->'bills'->0;
  perform pg_temp.ok((v_b0->>'days')::int = 18, 'E days 18: ' || v_b0::text);
  perform pg_temp.ok((v_b0->'lines'->0->>'open_qty')::numeric = 4, 'E open qty 4 (6 - 2 issued): ' || v_b0::text);
  perform pg_temp.ok(v_b0->'lines'->0->>'unit' = 'fixture issue unit' and v_b0->'lines'->0->>'product_name' = 'Issue fx M2'
    and (v_b0->'lines'->0->>'qty_decimals')::int = 0 and jsonb_array_length(v_b0->'lines') = 1, 'E line shape: ' || v_b0::text);
  perform pg_temp.ok(v_b0->>'confirmed_by_name' = 'Issue Executive' and v_b0->>'supplier_name' = 'Issue supplier' and v_b0->>'number' like 'BKP-%', 'E header: ' || v_b0::text);
  v_b0 := v_q->'bills'->1;
  perform pg_temp.ok((v_b0->>'days')::int = 15 and (v_b0->'lines'->0->>'open_qty')::numeric = 10, 'A days 15 open 10: ' || v_b0::text);
  perform pg_temp.ok(not (v_q::text ~ 'cents|price|cost'), 'no cost figures: ' || v_q::text);

  -- Cap at 20 with the full count: 19 more old bills make 21.
  for v_i in 1..19 loop perform pg_temp.bill(v_m1, '1', 30); end loop;
  v_q := pg_temp.queue();
  perform pg_temp.ok((v_q->>'total_bills')::int = 21 and jsonb_array_length(v_q->'bills') = 20, 'cap 20 of 21: ' || (v_q->>'total_bills'));
  perform pg_temp.ok((v_q->'bills'->0->>'days')::int = 30 and (v_q->'bills'->18->>'days')::int = 30 and (v_q->'bills'->19->>'days')::int = 18, 'the 19 oldest (30d) come first, E (18d) last');
  perform pg_temp.ok(position(v_a::text in pg_temp.ids(v_q)) = 0 and position(v_e::text in pg_temp.ids(v_q)) > 0, 'A (youngest) cut off, E kept: ' || pg_temp.ids(v_q));
end $$;

reset role;
select 'PASS: Stock work queue: Executive only, 14-day threshold, warehouse Lots only, partial issue, reversed bill, opening Lot, oldest first, cap 20 with total';
rollback;

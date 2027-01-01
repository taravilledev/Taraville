-- Disposable local PostgreSQL ONLY, after all migrations (supabase migration up on the local stack).
-- No remote execution. Fixtures and mutations roll back. Stock singletons and any existing bills/Lots are reset INSIDE the transaction only.
-- BKP Stock MVP B10 (ADR 0073): stock_project_cost and stock_project_documents (read only).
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

reset role;
insert into private.stock_expense_categories (id, label) values ('97500000-0000-4000-a000-000000000001', 'Cost fx transport');
insert into private.stock_project_plots (id, project_id, name, created_by) values
 ('97700000-0000-4000-a000-000000000001', '97600000-0000-4000-a000-000000000001', 'Plot A', '97000000-0000-4000-a000-000000000002'),
 ('97700000-0000-4000-a000-000000000002', '97600000-0000-4000-a000-000000000001', 'Plot B', '97000000-0000-4000-a000-000000000002');
set local role authenticated;

create function pg_temp.hdr(p_no text, p_mode text, p_inv text default '0') returns jsonb language sql as $$
  select jsonb_build_object('supplier_id', '97400000-0000-4000-a000-000000000001', 'supplier_bill_no', p_no, 'bill_date', pg_temp.today(), 'vat_mode', p_mode, 'invoice_vat_cents', p_inv) $$;
create function pg_temp.mat(p_product text, p_qty text, p_price text, p_project text default null, p_plot text default null) returns jsonb language sql as $$
  select jsonb_build_object('kind', 'material', 'product_id', p_product, 'quantity', p_qty, 'unit_price_centi', p_price, 'project_id', p_project, 'plot_id', p_plot) $$;
create function pg_temp.exp(p_qty text, p_price text, p_project text default null) returns jsonb language sql as $$
  select jsonb_build_object('kind', 'expense', 'expense_category_id', '97500000-0000-4000-a000-000000000001', 'quantity', p_qty, 'unit_price_centi', p_price, 'project_id', p_project) $$;
create function pg_temp.disc(p_cents text, p_project text default null) returns jsonb language sql as $$
  select jsonb_build_object('kind', 'discount', 'discount_cents', p_cents, 'project_id', p_project) $$;
create function pg_temp.save(p_hdr jsonb, p_lines jsonb) returns jsonb language sql as $$
  select public.stock_save_bill_draft(null, null, p_hdr, p_lines, gen_random_uuid()) $$;
create function pg_temp.confirmed(p_hdr jsonb, p_lines jsonb) returns uuid language plpgsql as $$
declare v_s jsonb;
begin
  v_s := pg_temp.save(p_hdr, p_lines);
  perform public.stock_confirm_bill((v_s->>'id')::uuid, (v_s->>'version')::bigint, false, null, null, gen_random_uuid());
  return (v_s->>'id')::uuid;
end $$;
create function pg_temp.cost(p text default '97600000-0000-4000-a000-000000000001') returns jsonb language sql as $$ select public.stock_project_cost(p::uuid) $$;
create function pg_temp.docs(p text default '97600000-0000-4000-a000-000000000001') returns jsonb language sql as $$ select public.stock_project_documents(p::uuid) $$;
create function pg_temp.t(p jsonb, k text) returns bigint language sql as $$ select (p->'totals'->>k)::bigint $$;

do $$
declare
  v_b1 uuid; v_b2 uuid; v_b3 uuid; v_draft jsonb; v_issue_b uuid; v_issue_n uuid; v_c jsonb; v_d jsonb; v_row jsonb; v_n integer; v_before integer; v_ids text; v_sorted text;
  v_m1 text := '97300000-0000-4000-a000-000000000001'; v_m2 text := '97300000-0000-4000-a000-000000000002'; v_m3 text := '97300000-0000-4000-a000-000000000003';
  v_f1 text := '97300000-0000-4000-a000-000000000004';
  v_p1 text := '97600000-0000-4000-a000-000000000001'; v_pa text := '97700000-0000-4000-a000-000000000001'; v_pb text := '97700000-0000-4000-a000-000000000002';
begin
  -- Permissions. No cost_view: cost refused, documents allowed. Sale: both refused. anon: refused. Unknown Project: refused.
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000004');
  perform pg_temp.expect_error('select public.stock_project_cost(''97600000-0000-4000-a000-000000000001'')', '42501', 'sales_permission_denied');
  perform pg_temp.ok(pg_temp.docs() = '[]'::jsonb, 'documents with stock.view only: empty list');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000006');
  perform pg_temp.expect_error('select public.stock_project_cost(''97600000-0000-4000-a000-000000000001'')', '42501', 'sales_permission_denied');
  perform pg_temp.ok(pg_temp.docs() = '[]'::jsonb, 'documents with view only');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000005');
  perform pg_temp.ok(pg_temp.t(pg_temp.cost(), 'paid_cents') = 0, 'cost_view user reads an empty Project');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000001');
  perform pg_temp.expect_error('select public.stock_project_cost(''97600000-0000-4000-a000-000000000001'')', '42501', 'sales_permission_denied');
  perform pg_temp.expect_error('select public.stock_project_documents(''97600000-0000-4000-a000-000000000001'')', '42501', 'sales_permission_denied');
  reset role; set local role anon;
  perform pg_temp.expect_error('select public.stock_project_cost(''97600000-0000-4000-a000-000000000001'')', '42501');
  perform pg_temp.expect_error('select public.stock_project_documents(''97600000-0000-4000-a000-000000000001'')', '42501');
  reset role; set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  perform pg_temp.expect_error('select public.stock_project_cost(gen_random_uuid())', '42501', 'project_unavailable');
  perform pg_temp.expect_error('select public.stock_project_documents(gen_random_uuid())', '42501', 'project_unavailable');
  v_c := pg_temp.cost();
  perform pg_temp.ok(v_c = '{"rows":[],"plots":[],"totals":{"vat_cents":"0","paid_cents":"0","unpaid_cents":"0","other_cents":"0","labour_cents":"0","expense_cents":"0","discount_cents":"0","material_cents":"0","pre_vat_cents":"0"},"row_count":0}'::jsonb, 'empty shape: ' || v_c::text);

  -- Fixtures. Bill 1 (no VAT): material to Plot A (10 x 0.10 = 1.00), expense 500.00, discount 20.00, plus a warehouse material and a warehouse expense.
  v_b1 := pg_temp.confirmed(pg_temp.hdr('CST-1', 'none'), jsonb_build_array(
    pg_temp.mat(v_m1, '10', '1000', v_p1, v_pa), pg_temp.exp('1', '5000000', v_p1), pg_temp.disc('2000', v_p1),
    pg_temp.mat(v_m2, '3', '1000'), pg_temp.exp('1', '100000')));
  -- Bill 2, VAT included: 1,070.00 -> 1,000.00 + 70.00, to the Project without a plot.
  v_b2 := pg_temp.confirmed(pg_temp.hdr('CST-2', 'included', '7000'), jsonb_build_array(pg_temp.mat(v_m3, '1', '10700000', v_p1)));
  -- Bill 3: warehouse only. Never listed for the Project. A draft with a Project line is not listed either.
  v_b3 := pg_temp.confirmed(pg_temp.hdr('CST-3', 'none'), jsonb_build_array(pg_temp.exp('2', '100000')));
  v_draft := pg_temp.save(pg_temp.hdr('CST-4', 'none'), jsonb_build_array(pg_temp.exp('1', '100000', v_p1)));
  -- Issues from the opening Lot F1 (10.00 each): 2 to Plot B, 1 without a plot.
  v_issue_b := pg_temp.issue(jsonb_build_array(pg_temp.line(v_f1, '2')), v_pb);
  v_issue_n := pg_temp.issue(jsonb_build_array(pg_temp.line(v_f1, '1')));

  v_c := pg_temp.cost();
  -- material = auto slip 1.00 + bill 2 1,000.00 + issues 20.00 + 10.00; expense 500.00; discount -20.00.
  perform pg_temp.ok(pg_temp.t(v_c, 'material_cents') = 100 + 100000 + 2000 + 1000, 'material: ' || v_c::text);
  perform pg_temp.ok(pg_temp.t(v_c, 'expense_cents') = 50000, 'expense: ' || v_c::text);
  perform pg_temp.ok(pg_temp.t(v_c, 'discount_cents') = -2000, 'discount negative: ' || v_c::text);
  perform pg_temp.ok(pg_temp.t(v_c, 'pre_vat_cents') = 103100 + 50000 - 2000, 'pre-VAT: ' || v_c::text);
  perform pg_temp.ok(pg_temp.t(v_c, 'vat_cents') = 7000, 'VAT shown beside cost (70.00): ' || v_c::text);
  perform pg_temp.ok(pg_temp.t(v_c, 'paid_cents') = 151100 + 7000, 'paid = pre-VAT + VAT: ' || v_c::text);
  -- Totals equal the sum of the Project's cost rows (read around the RPC).
  perform pg_temp.ok(pg_temp.q(format($f$select sum(pre_vat_cents)::text || '/' || sum(vat_cents)::text from private.stock_cost_rows where project_id = %L$f$, v_p1)) = '151100/7000', 'totals = sum of cost rows');
  -- Plots: A, B, and the no-plot entry; they add up to the totals.
  perform pg_temp.ok(jsonb_array_length(v_c->'plots') = 3, 'three plot entries: ' || (v_c->'plots')::text);
  perform pg_temp.ok((select count(*) from jsonb_array_elements(v_c->'plots') e where e->>'plot_id' is null) = 1, 'no-plot entry exists');
  perform pg_temp.ok((select e->>'plot_name' from jsonb_array_elements(v_c->'plots') e where e->>'plot_id' = v_pa) = 'Plot A'
    and (select (e->>'pre_vat_cents')::bigint from jsonb_array_elements(v_c->'plots') e where e->>'plot_id' = v_pa) = 100, 'Plot A entry: ' || (v_c->'plots')::text);
  perform pg_temp.ok((select sum((e->>'pre_vat_cents')::bigint) from jsonb_array_elements(v_c->'plots') e) = pg_temp.t(v_c, 'pre_vat_cents')
    and (select sum((e->>'vat_cents')::bigint) from jsonb_array_elements(v_c->'plots') e) = pg_temp.t(v_c, 'vat_cents')
    and (select sum((e->>'material_cents')::bigint + (e->>'expense_cents')::bigint + (e->>'discount_cents')::bigint) from jsonb_array_elements(v_c->'plots') e) = pg_temp.t(v_c, 'pre_vat_cents'), 'plots sum to totals');
  perform pg_temp.ok((select (e->>'pre_vat_cents')::bigint from jsonb_array_elements(v_c->'plots') e where e->>'plot_id' = v_pb) = 2000, 'Plot B cost 20.00');

  -- Money gate: bill 2 material shows pre-VAT as cost and VAT apart.
  v_row := (select e from jsonb_array_elements(v_c->'rows') e where e->>'doc_number' = pg_temp.q(format($f$select number from private.stock_bills where id = %L$f$, v_b2)));
  perform pg_temp.ok(v_row->>'pre_vat_cents' = '100000' and v_row->>'vat_cents' = '7000' and v_row->>'category' = 'material', 'VAT bill row: ' || coalesce(v_row::text, 'null'));

  -- Rows: 3 (bill 1) + 1 (bill 2) + 2 issues = 6. Warehouse lines never appear.
  perform pg_temp.ok((v_c->>'row_count')::int = 6 and jsonb_array_length(v_c->'rows') = 6, 'six rows: ' || (v_c->'rows')::text);
  v_row := (select e from jsonb_array_elements(v_c->'rows') e where e->>'category' = 'material' and e->>'plot_id' = v_pa);
  perform pg_temp.ok(v_row->>'doc_kind' = 'bill' and v_row->>'doc_id' = v_b1::text and v_row->>'label' = 'Issue fx M1' and v_row->>'plot_name' = 'Plot A'
    and v_row->>'doc_number' = pg_temp.q(format($f$select number from private.stock_bills where id = %L$f$, v_b1)), 'auto-slip row shows the bill: ' || coalesce(v_row::text, 'null'));
  v_row := (select e from jsonb_array_elements(v_c->'rows') e where e->>'doc_id' = v_issue_b::text);
  perform pg_temp.ok(v_row->>'doc_kind' = 'issue' and v_row->>'label' = 'Issue fx F1' and v_row->>'plot_name' = 'Plot B'
    and v_row->>'doc_number' = pg_temp.q(format($f$select number from private.stock_slips where id = %L$f$, v_issue_b)), 'issue row shows the slip: ' || coalesce(v_row::text, 'null'));
  v_row := (select e from jsonb_array_elements(v_c->'rows') e where e->>'category' = 'expense');
  perform pg_temp.ok(v_row->>'label' = 'Cost fx transport' and v_row->>'doc_kind' = 'bill' and v_row->>'doc_id' = v_b1::text and v_row->>'pre_vat_cents' = '50000', 'expense row: ' || v_row::text);
  v_row := (select e from jsonb_array_elements(v_c->'rows') e where e->>'category' = 'discount');
  perform pg_temp.ok(v_row->>'label' = 'ส่วนลด' and v_row->>'pre_vat_cents' = '-2000' and v_row->>'doc_id' = v_b1::text, 'discount row: ' || v_row::text);
  perform pg_temp.ok(not exists (select 1 from jsonb_array_elements(v_c->'rows') e where e->>'doc_id' = v_b3::text or e->>'label' = 'Issue fx M2'), 'warehouse lines never appear');
  -- Newest first.
  -- Every row of this transaction has the same time, so make the one on top a day older: it must go to the bottom.
  perform pg_temp.run(format($f$update private.stock_cost_rows set created_at = created_at - interval '1 day' where id = %L$f$, v_c->'rows'->0->>'id'));
  perform pg_temp.ok(pg_temp.cost()->'rows'->-1->>'id' = v_c->'rows'->0->>'id', 'newest first');

  -- Documents: bill 1, bill 2, two issues. Not bill 3 (warehouse), not the draft.
  v_d := pg_temp.docs();
  perform pg_temp.ok(jsonb_array_length(v_d) = 4, 'four documents: ' || v_d::text);
  perform pg_temp.ok((select e->'plot_names' from jsonb_array_elements(v_d) e where e->>'id' = v_b1::text) = '["Plot A"]'::jsonb
    and (select e->'plot_names' from jsonb_array_elements(v_d) e where e->>'id' = v_issue_b::text) = '["Plot B"]'::jsonb
    and (select e->'plot_names' from jsonb_array_elements(v_d) e where e->>'id' = v_issue_n::text) = '[]'::jsonb
    and (select e->'plot_names' from jsonb_array_elements(v_d) e where e->>'id' = v_b2::text) = '[]'::jsonb, 'plot names: ' || v_d::text);
  perform pg_temp.ok(not exists (select 1 from jsonb_array_elements(v_d) e where e->>'id' in (v_b3::text, v_draft->>'id')) and not v_d::text ~ 'cents', 'no warehouse bill, no draft, no amounts');
  perform pg_temp.ok((select count(*) from jsonb_array_elements(v_d) e where e->>'doc_kind' = 'bill') = 2 and (select count(*) from jsonb_array_elements(v_d) e where (e->>'reversed')::boolean) = 0, 'kinds and reversed flags');

  -- Reverse the issue to Plot B (Executive): totals drop by 20.00, it leaves the row list, the document stays as reversed.
  v_before := (v_c->>'row_count')::int;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  perform public.stock_reverse_issue(v_issue_b, 'cost check', gen_random_uuid());
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  v_c := pg_temp.cost();
  perform pg_temp.ok(pg_temp.t(v_c, 'material_cents') = 100 + 100000 + 1000 and pg_temp.t(v_c, 'pre_vat_cents') = 149100 and pg_temp.t(v_c, 'paid_cents') = 156100, 'totals dropped: ' || (v_c->'totals')::text);
  perform pg_temp.ok((v_c->>'row_count')::int = v_before - 1 and not exists (select 1 from jsonb_array_elements(v_c->'rows') e where e->>'doc_id' = v_issue_b::text), 'reversed issue left the row list: ' || (v_c->'rows')::text);
  perform pg_temp.ok(pg_temp.q(format($f$select count(*)::text from private.stock_cost_rows where slip_line_id in (select id from private.stock_slip_lines where slip_id = %L)$f$, v_issue_b)) = '2', 'both cost rows still exist');
  perform pg_temp.ok((select (e->>'pre_vat_cents')::bigint from jsonb_array_elements(v_c->'plots') e where e->>'plot_id' = v_pb) = 0, 'Plot B nets to 0 and keeps its entry');
  perform pg_temp.ok((select (e->>'reversed')::boolean from jsonb_array_elements(pg_temp.docs()) e where e->>'id' = v_issue_b::text), 'documents list it as reversed');

  -- Reverse bill 2: its material row and the negating row go; VAT nets to 0.
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  perform public.stock_reverse_bill(v_b2, 'cost check', gen_random_uuid());
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  v_c := pg_temp.cost();
  perform pg_temp.ok(pg_temp.t(v_c, 'vat_cents') = 0 and pg_temp.t(v_c, 'pre_vat_cents') = 49100 - 0 and (v_c->>'row_count')::int = v_before - 2, 'bill reversed: ' || (v_c->'totals')::text);
  perform pg_temp.ok((select (e->>'reversed')::boolean from jsonb_array_elements(pg_temp.docs()) e where e->>'id' = v_b2::text), 'reversed bill is listed as reversed');

  -- 201 listed rows: 200 shown, row_count 201 (rows added directly, inside this transaction).
  select count(*) into v_n from jsonb_array_elements(v_c->'rows');
  perform pg_temp.run(format($f$insert into private.stock_cost_rows (project_id, kind, pre_vat_cents, vat_cents, bill_id, bill_line_id, expense_category_id, created_at)
    select %L, 'expense', 1, 0, l.bill_id, l.id, l.expense_category_id, now() + make_interval(secs => g)
      from private.stock_bill_lines l, generate_series(1, %s) g where l.bill_id = %L and l.kind = 'expense' and l.project_id = %L$f$, v_p1, 201 - v_n, v_b1, v_p1));
  v_c := pg_temp.cost();
  perform pg_temp.ok((v_c->>'row_count')::int = 201 and jsonb_array_length(v_c->'rows') = 200, '201 rows: 200 shown: ' || (v_c->>'row_count') || '/' || jsonb_array_length(v_c->'rows'));
  perform pg_temp.ok(pg_temp.t(v_c, 'expense_cents') = 50000 + (201 - v_n), 'totals cover every row, not the 200');
end $$;

-- ADR 0085: sales_executive_summary carries the same cost. P1 gets a sales case; P2 gets one and has no cost.
reset role;
update private.stock_expense_categories set cost_group = 'other' where cost_group <> 'other';
update private.stock_expense_categories set cost_group = 'labour' where id = '97500000-0000-4000-a000-000000000001';
insert into public.leads(id, brand, first_name, last_name, phone, owner_id, created_by, create_request_id, create_payload_hash, privacy_mode)
values ('97800000-0000-4000-a000-000000000001', 'BAAN_KUNAPAP', 'Fixture', 'cost', '0000000000', '97000000-0000-4000-a000-000000000002', '97000000-0000-4000-a000-000000000002', gen_random_uuid(), repeat('0', 64), 'synthetic');
insert into private.sales_customers(id, brand, full_name, created_by) values ('97810000-0000-4000-a000-000000000001', 'BAAN_KUNAPAP', 'Fixture cost', '97000000-0000-4000-a000-000000000002');
insert into private.sales_cases(id, code, brand, lead_id, project_id, customer_id, responsible_id, status, customer_snapshot, created_by)
select v.id::uuid, v.code, 'BAAN_KUNAPAP', '97800000-0000-4000-a000-000000000001', v.project::uuid, '97810000-0000-4000-a000-000000000001',
  '97000000-0000-4000-a000-000000000002', 'draft', '{"full_name":"Fixture cost"}', '97000000-0000-4000-a000-000000000002'
from (values ('97820000-0000-4000-a000-000000000001', 'COST-P1', '97600000-0000-4000-a000-000000000001'),
  ('97820000-0000-4000-a000-000000000002', 'COST-P2', '97600000-0000-4000-a000-000000000002')) v(id, code, project);
set local role authenticated;
create function pg_temp.summary_cost(p_from date default null) returns jsonb language sql as $$
  select e->'cost' from jsonb_array_elements(public.sales_executive_summary(p_from, null)) e where e->>'code' = 'COST-P1' $$;
do $$
declare v_c jsonb; v_t jsonb;
begin
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  perform pg_temp.expect_error('select public.sales_executive_summary(null, null)', '42501', 'executive_required');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  v_c := pg_temp.summary_cost();
  v_t := pg_temp.cost()->'totals';
  perform pg_temp.ok(v_c = jsonb_build_object('material', v_t->>'material_cents', 'labour', v_t->>'labour_cents',
    'other', ((v_t->>'other_cents')::bigint + (v_t->>'discount_cents')::bigint)::text), 'summary cost = project cost: ' || v_c::text);
  perform pg_temp.ok((v_c->>'labour')::bigint > 0 and v_c->>'other' = '-2000', 'labour by group, discount under other: ' || v_c::text);
  perform pg_temp.ok(pg_temp.summary_cost((now() at time zone 'Asia/Bangkok')::date + 1) = v_c, 'the date filter leaves cost unchanged');
  perform pg_temp.ok((select e->'cost' from jsonb_array_elements(public.sales_executive_summary(null, null)) e where e->>'code' = 'COST-P2') = 'null'::jsonb, 'no cost rows: null');
end $$;
-- Every document of the Project reversed: cost is null again, not zero.
reset role;
insert into private.stock_cost_rows (project_id, kind, pre_vat_cents, vat_cents, bill_id, bill_line_id, slip_line_id, product_id, expense_category_id)
select project_id, kind, -pre_vat_cents, -vat_cents, bill_id, bill_line_id, slip_line_id, product_id, expense_category_id
from private.stock_cost_rows where project_id = '97600000-0000-4000-a000-000000000001';
set local role authenticated;
do $$ begin
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  perform pg_temp.ok(pg_temp.summary_cost() = 'null'::jsonb, 'fully reversed cost: null');
end $$;
rollback;

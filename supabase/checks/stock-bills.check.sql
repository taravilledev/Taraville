-- Disposable local PostgreSQL ONLY, after all migrations (supabase migration up on the local stack).
-- No remote execution. Fixtures and mutations roll back. Stock singletons and any existing bills/Lots are reset INSIDE the transaction only.
-- BKP Stock MVP B5a: purchase bills (privileges, money, gates, cut-over, posting, product lock).
-- This session does not load safeupdate (PostgREST sessions do): scripts/stock-foundation.check.mts section 9 covers every write RPC over HTTP.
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
create function pg_temp.ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin if p_cond is not true then raise exception 'FAILED: %', p_msg; end if; end $$;
-- Builders. Header: supplier, bill no, date, vat mode, invoice VAT (satang).
create function pg_temp.hdr(p_supplier text, p_no text, p_date text, p_mode text, p_inv text default '0') returns jsonb language sql as $$
  select jsonb_build_object('supplier_id', p_supplier, 'supplier_bill_no', p_no, 'bill_date', p_date, 'vat_mode', p_mode, 'invoice_vat_cents', p_inv) $$;
create function pg_temp.mat(p_product text, p_qty text, p_price text, p_project text default null, p_plot text default null) returns jsonb language sql as $$
  select jsonb_build_object('kind', 'material', 'product_id', p_product, 'quantity', p_qty, 'unit_price_centi', p_price, 'project_id', p_project, 'plot_id', p_plot) $$;
create function pg_temp.exp(p_cat text, p_qty text, p_price text, p_project text default null) returns jsonb language sql as $$
  select jsonb_build_object('kind', 'expense', 'expense_category_id', p_cat, 'quantity', p_qty, 'unit_price_centi', p_price, 'project_id', p_project) $$;
create function pg_temp.disc(p_cents text, p_project text default null) returns jsonb language sql as $$
  select jsonb_build_object('kind', 'discount', 'discount_cents', p_cents, 'project_id', p_project) $$;
create function pg_temp.save(p_hdr jsonb, p_lines jsonb) returns jsonb language sql as $$
  select public.stock_save_bill_draft(null, null, p_hdr, p_lines, gen_random_uuid()) $$;
create function pg_temp.confirm(p_save jsonb, p_ack boolean default false, p_late text default null, p_over jsonb default null) returns jsonb language sql as $$
  select public.stock_confirm_bill((p_save->>'id')::uuid, (p_save->>'version')::bigint, p_ack, p_late, p_over, gen_random_uuid()) $$;
create function pg_temp.line(p_save jsonb, p_no integer) returns jsonb language sql as $$
  select public.stock_bill((p_save->>'id')::uuid)->'lines'->(p_no - 1) $$;
create function pg_temp.today() returns text language sql as $$ select ((now() at time zone 'Asia/Bangkok')::date)::text $$;

-- 1 Sale (no grant), 2 Executive, 3 Staff with every grant, 4 receive+view without cost_view, 5 receive+cost_view+view without issue, 6 view only.
insert into auth.users(id) values
 ('96000000-0000-4000-a000-000000000001'), ('96000000-0000-4000-a000-000000000002'), ('96000000-0000-4000-a000-000000000003'),
 ('96000000-0000-4000-a000-000000000004'), ('96000000-0000-4000-a000-000000000005'), ('96000000-0000-4000-a000-000000000006');
insert into public.staff(id, full_name, role, is_active) values
 ('96000000-0000-4000-a000-000000000001', 'Bills Sale', 'sale', true),
 ('96000000-0000-4000-a000-000000000002', 'Bills Executive', 'executive', true),
 ('96000000-0000-4000-a000-000000000003', 'Bills Full', 'sale', true),
 ('96000000-0000-4000-a000-000000000004', 'Bills No cost view', 'sale', true),
 ('96000000-0000-4000-a000-000000000005', 'Bills No issue', 'sale', true),
 ('96000000-0000-4000-a000-000000000006', 'Bills View only', 'sale', true)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
-- ADR 0080: Staff (stored 'sale') holds every default grant. These fixtures model people with no grants: switch every action off,
-- then each case below enables only what it tests.
insert into private.sales_capabilities(staff_id, action, enabled, scope, changed_by)
select s.id, a, false, 'all', s.id from public.staff s cross join unnest(array['case.view','case.create','case.edit','financial.view','financial.prepare','financial.confirm','receipt.issue','receipt.cancel','refund.request','refund.approve','refund.pay','contract.sign','contract.amend','contract.cancel','billing.issue','acceptance.record','catalog.manage','stock.view','stock.cost_view','stock.receive','stock.issue','stock.product.maintain','stock.supplier.maintain','stock.project.maintain','website.manage']) a
where s.role = 'sale' and s.id::text like '96000000-%'
on conflict (staff_id, action) do update set enabled = false, scope = 'all';


-- Clean slate inside this transaction only (child tables first).
delete from private.stock_cost_rows;
delete from private.stock_slip_lines;
delete from private.stock_slips;
delete from private.stock_lots;
delete from private.stock_bill_lines;
delete from private.stock_bills;
delete from private.stock_opening_lines;
delete from private.stock_openings;
update private.stock_settings set cutover_date = null, vat_rate_bp = 700, opening_confirmed_at = null, cutover_locked_at = null, version = 1;

insert into private.stock_units (id, label) values ('96200000-0000-4000-a000-000000000001', 'fixture bills unit'), ('96200000-0000-4000-a000-000000000002', 'fixture bills unit 2');
insert into private.stock_products (id, name, unit_id, qty_decimals, is_active, created_by) values
 ('96300000-0000-4000-a000-000000000001', 'Bills whole', '96200000-0000-4000-a000-000000000001', 0, true, '96000000-0000-4000-a000-000000000002'),
 ('96300000-0000-4000-a000-000000000002', 'Bills three decimals', '96200000-0000-4000-a000-000000000001', 3, true, '96000000-0000-4000-a000-000000000002'),
 ('96300000-0000-4000-a000-000000000003', 'Bills inactive', '96200000-0000-4000-a000-000000000001', 0, false, '96000000-0000-4000-a000-000000000002'),
 ('96300000-0000-4000-a000-000000000004', 'Bills no lots', '96200000-0000-4000-a000-000000000001', 0, true, '96000000-0000-4000-a000-000000000002');
insert into private.stock_suppliers (id, name, is_active, created_by) values
 ('96400000-0000-4000-a000-000000000001', 'Bills supplier A', true, '96000000-0000-4000-a000-000000000002'),
 ('96400000-0000-4000-a000-000000000002', 'Bills supplier B', true, '96000000-0000-4000-a000-000000000002'),
 ('96400000-0000-4000-a000-000000000003', 'Bills supplier inactive', false, '96000000-0000-4000-a000-000000000002');
insert into private.stock_expense_categories (id, label, is_active) values ('96500000-0000-4000-a000-000000000001', 'fixture bills inactive category', false);
insert into private.stock_expense_categories (id, label) values ('96500000-0000-4000-a000-000000000002', 'fixture bills transport');
-- Projects: P1 and P2 active, P3 cancelled ten days ago.
insert into public.projects (id, code, brand, origin, site_name, created_by, create_request_id) values
 ('96600000-0000-4000-a000-000000000001', private.walkin_next_project_code('BKP'), 'BAAN_KUNAPAP', 'stock', 'Bills P1', '96000000-0000-4000-a000-000000000002', gen_random_uuid()),
 ('96600000-0000-4000-a000-000000000002', private.walkin_next_project_code('BKP'), 'BAAN_KUNAPAP', 'stock', 'Bills P2', '96000000-0000-4000-a000-000000000002', gen_random_uuid());
insert into public.projects (id, code, brand, origin, site_name, created_by, create_request_id, status, cancelled_at, cancelled_by, cancel_request_id, cancel_reason) values
 ('96600000-0000-4000-a000-000000000003', private.walkin_next_project_code('BKP'), 'BAAN_KUNAPAP', 'stock', 'Bills P3 cancelled', '96000000-0000-4000-a000-000000000002', gen_random_uuid(),
  'cancelled', now() - interval '10 days', '96000000-0000-4000-a000-000000000002', gen_random_uuid(), 'fixture');
insert into private.stock_project_plots (id, project_id, name, created_by) values
 ('96700000-0000-4000-a000-000000000001', '96600000-0000-4000-a000-000000000001', 'Plot of P1', '96000000-0000-4000-a000-000000000002'),
 ('96700000-0000-4000-a000-000000000002', '96600000-0000-4000-a000-000000000002', 'Plot of P2', '96000000-0000-4000-a000-000000000002');

-- Privileges and shape.
do $$ declare v_sig text;
begin
  foreach v_sig in array array['stock_save_bill_draft(uuid,bigint,jsonb,jsonb,uuid)', 'stock_delete_bill_draft(uuid,bigint,uuid)',
    'stock_confirm_bill(uuid,bigint,boolean,text,jsonb,uuid)', 'stock_check_duplicate(uuid,text)', 'stock_supplier_vat_default(uuid)',
    'stock_bills(date,text,uuid)', 'stock_bill(uuid)'] loop
    if has_function_privilege('anon', 'public.' || v_sig, 'EXECUTE') or has_function_privilege('public', 'public.' || v_sig, 'EXECUTE')
      or has_function_privilege('anon', 'private.' || v_sig, 'EXECUTE') or has_function_privilege('public', 'private.' || v_sig, 'EXECUTE') then
      raise exception '% must not be executable by anon or public', v_sig;
    end if;
    if not has_function_privilege('authenticated', 'public.' || v_sig, 'EXECUTE') or not has_function_privilege('authenticated', 'private.' || v_sig, 'EXECUTE') then
      raise exception '% must be executable by authenticated', v_sig;
    end if;
  end loop;
  if has_function_privilege('authenticated', 'private.stock_bill_price(uuid,text,integer,bigint,boolean)', 'EXECUTE')
    or has_function_privilege('anon', 'private.stock_bill_price(uuid,text,integer,bigint,boolean)', 'EXECUTE') then
    raise exception 'The pricing helper must not be executable by API roles';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in
    ('stock_save_bill_draft', 'stock_delete_bill_draft', 'stock_confirm_bill', 'stock_check_duplicate', 'stock_supplier_vat_default', 'stock_bills', 'stock_bill') and p.prosecdef) then
    raise exception 'Public wrappers must be security invoker';
  end if;
  if has_table_privilege('authenticated', 'private.stock_bills', 'SELECT') or has_table_privilege('authenticated', 'private.stock_bill_lines', 'INSERT')
    or has_table_privilege('authenticated', 'private.stock_slips', 'SELECT') or has_table_privilege('authenticated', 'private.stock_slip_lines', 'SELECT')
    or has_table_privilege('authenticated', 'private.stock_cost_rows', 'SELECT') or has_table_privilege('anon', 'private.stock_bills', 'SELECT') then
    raise exception 'API roles must not touch the bill tables';
  end if;
end $$;

do $$ begin
  set local role anon;
  perform pg_temp.expect_error($q$select public.stock_bills(null, null, null)$q$, '42501');
  perform pg_temp.expect_error($q$select public.stock_bill(gen_random_uuid())$q$, '42501');
  perform pg_temp.expect_error($q$select public.stock_save_bill_draft(null, null, '{}'::jsonb, '[]'::jsonb, gen_random_uuid())$q$, '42501');
  perform pg_temp.expect_error($q$select public.stock_confirm_bill(gen_random_uuid(), 1, false, null, null, gen_random_uuid())$q$, '42501');
  reset role;
end $$;

-- Grants and the confirmed opening (cut-over 2026-11-01).
set local role authenticated;
select pg_temp.as_user('96000000-0000-4000-a000-000000000002');
select public.sales_set_capability(a.id::uuid, c, 'all', true, gen_random_uuid())
from (values ('96000000-0000-4000-a000-000000000003', array['stock.view', 'stock.cost_view', 'stock.receive', 'stock.issue']),
  ('96000000-0000-4000-a000-000000000004', array['stock.view', 'stock.receive']),
  ('96000000-0000-4000-a000-000000000005', array['stock.view', 'stock.cost_view', 'stock.receive']),
  ('96000000-0000-4000-a000-000000000006', array['stock.view'])) a(id, caps), unnest(a.caps) c;
select public.stock_set_cutover('2026-11-01', 1, gen_random_uuid());
do $$ declare v_r jsonb;
begin
  v_r := public.stock_save_opening_draft(null, null, '[]'::jsonb, gen_random_uuid());
  perform public.stock_confirm_opening((v_r->>'id')::uuid, (v_r->>'version')::bigint, null, null, gen_random_uuid());
end $$;
reset role;

-- Refused actors.
do $$ declare v_actor text; v_sql text; v_save jsonb;
begin
  set local role authenticated;
  -- Sale with no grant: every RPC refused.
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000001');
  foreach v_sql in array array[
    $q$select public.stock_bills(null, null, null)$q$, $q$select public.stock_bill(gen_random_uuid())$q$,
    $q$select public.stock_check_duplicate(gen_random_uuid(), 'x')$q$, $q$select public.stock_supplier_vat_default(gen_random_uuid())$q$,
    $q$select public.stock_save_bill_draft(null, null, '{}'::jsonb, '[]'::jsonb, gen_random_uuid())$q$,
    $q$select public.stock_delete_bill_draft(gen_random_uuid(), 1, gen_random_uuid())$q$,
    $q$select public.stock_confirm_bill(gen_random_uuid(), 1, false, null, null, gen_random_uuid())$q$] loop
    perform pg_temp.expect_error(v_sql, '42501', 'sales_permission_denied');
  end loop;
  -- Receive without cost_view: save and confirm refused; view-only: lists readable, writes refused.
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000004');
  perform pg_temp.expect_error($q$select public.stock_save_bill_draft(null, null, '{}'::jsonb, '[]'::jsonb, gen_random_uuid())$q$, '42501', 'sales_permission_denied');
  perform pg_temp.expect_error($q$select public.stock_confirm_bill(gen_random_uuid(), 1, false, null, null, gen_random_uuid())$q$, '42501', 'sales_permission_denied');
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000006');
  perform pg_temp.expect_error($q$select public.stock_save_bill_draft(null, null, '{}'::jsonb, '[]'::jsonb, gen_random_uuid())$q$, '42501', 'sales_permission_denied');
  perform pg_temp.expect_error($q$select public.stock_check_duplicate(gen_random_uuid(), 'x')$q$, '42501', 'sales_permission_denied');
  perform pg_temp.ok(public.stock_bills(null, null, null)->'bills' = '[]'::jsonb, 'view-only reads an empty list');
  -- Project line needs issue: refused at save for the no-issue actor, and at confirm for a bill someone else saved.
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000005');
  perform pg_temp.expect_error(format($q$select pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'NI-1', pg_temp.today(), 'none'),
    jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '10000', '96600000-0000-4000-a000-000000000001')))$q$), '42501', 'sales_permission_denied');
  v_save := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'NI-2', pg_temp.today(), 'none'),
    jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '10000')));
  perform pg_temp.ok(pg_temp.confirm(v_save) ? 'number', 'warehouse-only bill confirms without issue');
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  v_save := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'NI-3', pg_temp.today(), 'none'),
    jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '10000', '96600000-0000-4000-a000-000000000001')));
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000005');
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb)$q$, v_save), '42501', 'sales_permission_denied');
  reset role;
end $$;

-- Money (accountant's expected values).
do $$ declare v_s jsonb; v_b jsonb; v_c jsonb;
begin
  set local role authenticated;
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  -- 3 x 41.3333 = 123.9999 -> 124.00
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'M-1', pg_temp.today(), 'none'),
    jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '3', '413333')));
  perform pg_temp.ok(pg_temp.line(v_s, 1)->>'line_cents' = '12400', 'rounding 3 x 41.3333 is 124.00');
  -- included 1,070.00 at 7% -> 1,000.00 + 70.00
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'M-2', pg_temp.today(), 'included', '7000'),
    jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '10700000')));
  perform pg_temp.ok(pg_temp.line(v_s, 1)->>'pre_vat_cents' = '100000' and pg_temp.line(v_s, 1)->>'vat_cents' = '7000', 'included split 1000.00 + 70.00');
  perform pg_temp.confirm(v_s);
  -- tie: the difference goes to the lowest line_no, and included moves pre-VAT the opposite way
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'M-3', pg_temp.today(), 'included', '7001'),
    jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '5350000'), pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '5350000')));
  perform pg_temp.confirm(v_s);
  perform pg_temp.ok(pg_temp.line(v_s, 1)->>'vat_cents' = '3501' and pg_temp.line(v_s, 1)->>'pre_vat_cents' = '49999'
    and pg_temp.line(v_s, 2)->>'vat_cents' = '3500' and pg_temp.line(v_s, 2)->>'pre_vat_cents' = '50000', 'tie goes to line 1, pre moves opposite');
  -- largest line wins over a lower line_no
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'M-4', pg_temp.today(), 'included', '4155'),
    jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '1000000'), pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '5350000')));
  perform pg_temp.confirm(v_s);
  perform pg_temp.ok(pg_temp.line(v_s, 1)->>'vat_cents' = '654' and pg_temp.line(v_s, 2)->>'vat_cents' = '3501', 'largest line takes the difference');
  -- added: 100 satang confirms, 101 does not
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'M-5', pg_temp.today(), 'added', '7100'),
    jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '10000000')));
  perform pg_temp.confirm(v_s);
  perform pg_temp.ok(pg_temp.line(v_s, 1)->>'vat_cents' = '7100', 'added: difference of 100 confirms');
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'M-6', pg_temp.today(), 'added', '7101'),
    jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '10000000')));
  perform pg_temp.ok(public.stock_bill((v_s->>'id')::uuid)#>>'{totals,difference_cents}' = '101', 'draft shows the difference');
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb)$q$, v_s), '22023', 'vat_mismatch');
  -- a difference within the 1-baht ceiling that flips the chosen line's VAT sign: 1.00 + 0.99 added -> 0.07 + 0.07, invoice 0 -> diff -14, line 1 would be -0.07
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'M-7', pg_temp.today(), 'added', '0'),
    jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '10000'), pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '9900')));
  perform pg_temp.ok(public.stock_bill((v_s->>'id')::uuid)#>>'{totals,difference_cents}' = '-14', 'sign flip: difference is within the ceiling');
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb)$q$, v_s), '22023', 'vat_mismatch');
  -- the same bill with invoice 0.07: line 1 drops to exactly 0, no flip, confirms
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'M-7b', pg_temp.today(), 'added', '7'),
    jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '10000'), pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '9900')));
  perform pg_temp.confirm(v_s);
  perform pg_temp.ok(pg_temp.line(v_s, 1)->>'vat_cents' = '0' and pg_temp.line(v_s, 2)->>'vat_cents' = '7', 'VAT down to exactly 0 is not a flip');
  -- mode none with an invoice VAT
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'M-8', pg_temp.today(), 'none', '100'),
    jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '500000')));
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb)$q$, v_s), '22023', 'vat_mismatch');
  -- difference with no material or expense line (discount only)
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'M-9', pg_temp.today(), 'added', '5'), jsonb_build_array(pg_temp.disc('1000')));
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb)$q$, v_s), '22023', 'vat_mismatch');
  reset role;

  -- the rate is copied at confirmation: saved at 7%, confirmed at 8%
  set local role authenticated;
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'M-10', pg_temp.today(), 'added', '8000'),
    jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '10000000')));
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000002');
  perform public.stock_set_vat_rate(800, pg_temp.q('select version from private.stock_settings')::bigint, gen_random_uuid());
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  perform pg_temp.confirm(v_s);
  perform pg_temp.ok(pg_temp.line(v_s, 1)->>'vat_cents' = '8000' and (public.stock_bill((v_s->>'id')::uuid)->>'vat_rate_bp') = '800', 'confirmed bill uses the rate copied at confirm');
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000002');
  perform public.stock_set_vat_rate(700, pg_temp.q('select version from private.stock_settings')::bigint, gen_random_uuid());
  reset role;
end $$;

-- Draft validation, replay, versions, delete.
do $$ declare v_s jsonb; v_r jsonb; v_id uuid; v_h jsonb := pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'V-1', pg_temp.today(), 'none');
  v_ok jsonb := jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '10000'));
begin
  set local role authenticated;
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  perform pg_temp.expect_error(format($q$select public.stock_save_bill_draft(null, null, '[]'::jsonb, '[]'::jsonb, gen_random_uuid())$q$), '22023', 'invalid_bill');
  perform pg_temp.expect_error($q$select public.stock_save_bill_draft(null, null, '{}'::jsonb, '{}'::jsonb, gen_random_uuid())$q$, '22023', 'invalid_bill_lines');
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h || '{"supplier_id":"96400000-0000-4000-a000-000000000003"}', v_ok), '22023', 'invalid_bill_supplier');
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h || '{"supplier_id":"nope"}', v_ok), '22023', 'invalid_bill_supplier');
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h || jsonb_build_object('supplier_bill_no', repeat('x', 101)), v_ok), '22023', 'invalid_supplier_bill_no');
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h || '{"supplier_bill_no":" - / "}', v_ok), '22023', 'invalid_supplier_bill_no');
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h || jsonb_build_object('bill_date', ((now() at time zone 'Asia/Bangkok')::date + 1)::text), v_ok), '22023', 'invalid_bill_date');
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h || '{"bill_date":"2026-13-45"}', v_ok), '22023', 'invalid_bill_date');
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h || '{"vat_mode":"both"}', v_ok), '22023', 'invalid_vat_mode');
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h || '{"invoice_vat_cents":"-1"}', v_ok), '22023', 'invalid_money');
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h, jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000003', '1', '100'))), '22023', 'invalid_bill_product');
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h, jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1.5', '100'))), '22023', 'invalid_quantity');
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h, jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', 'x'))), '22023', 'invalid_money');
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h, jsonb_build_array(pg_temp.exp('96500000-0000-4000-a000-000000000001', '1', '100'))), '22023', 'invalid_expense_category');
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h, jsonb_build_array(pg_temp.disc('0'))), '22023', 'invalid_money');
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h, jsonb_build_array(pg_temp.disc('100'), pg_temp.disc('200'))), '22023', 'duplicate_discount');
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h, jsonb_build_array(jsonb_build_object('kind', 'gift'))), '22023', 'invalid_bill_lines');
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h, jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '100', null, '96700000-0000-4000-a000-000000000001'))), '22023', 'invalid_plot');
  -- a plot of another Project
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h, jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '100', '96600000-0000-4000-a000-000000000001', '96700000-0000-4000-a000-000000000002'))), '22023', 'invalid_plot');
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h, jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '100', gen_random_uuid()::text))), '42501', 'project_unavailable');
  perform pg_temp.expect_error(format($q$select pg_temp.save(%L::jsonb, %L::jsonb)$q$, v_h, jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '100', '96600000-0000-4000-a000-000000000003'))), '22023', 'project_cancelled');
  perform pg_temp.ok(pg_temp.q($q$select count(*) from private.stock_bills where supplier_bill_no = 'V-1'$q$)::int = 0, 'failed saves leave nothing');

  -- replay and request conflict
  v_id := gen_random_uuid();
  v_r := public.stock_save_bill_draft(null, null, v_h, v_ok, v_id);
  perform pg_temp.ok(public.stock_save_bill_draft(null, null, v_h, v_ok, v_id) = v_r, 'save replay returns the same result');
  perform pg_temp.ok(pg_temp.q($q$select count(*) from private.stock_bills where supplier_bill_no = 'V-1'$q$)::int = 1, 'replay creates no second draft');
  perform pg_temp.expect_error(format($q$select public.stock_save_bill_draft(null, null, %L::jsonb, %L::jsonb, %L)$q$, v_h || '{"supplier_bill_no":"V-1b"}', v_ok, v_id), '22023', 'request_conflict');
  perform pg_temp.ok((v_r->>'version')::int = 1, 'new draft is version 1');
  -- edit: replaces lines, bumps version
  v_s := public.stock_save_bill_draft((v_r->>'id')::uuid, 1, v_h, v_ok || v_ok, gen_random_uuid());
  perform pg_temp.ok((v_s->>'version')::int = 2 and jsonb_array_length(public.stock_bill((v_s->>'id')::uuid)->'lines') = 2, 'edit replaces lines and bumps the version');
  perform pg_temp.expect_error(format($q$select public.stock_save_bill_draft(%L, 1, %L::jsonb, %L::jsonb, gen_random_uuid())$q$, v_s->>'id', v_h, v_ok), 'PT409', 'stale_bill');
  perform pg_temp.expect_error(format($q$select public.stock_confirm_bill(%L, 1, false, null, null, gen_random_uuid())$q$, v_s->>'id'), 'PT409', 'stale_bill');
  perform pg_temp.expect_error(format($q$select public.stock_delete_bill_draft(%L, 1, gen_random_uuid())$q$, v_s->>'id'), 'PT409', 'stale_bill');
  perform pg_temp.expect_error($q$select public.stock_save_bill_draft(gen_random_uuid(), 1, '{}'::jsonb, '[]'::jsonb, gen_random_uuid())$q$, '42501', 'bill_unavailable');
  -- delete: replay-safe, removes the lines
  v_id := gen_random_uuid();
  perform public.stock_delete_bill_draft((v_s->>'id')::uuid, (v_s->>'version')::bigint, v_id);
  perform pg_temp.ok(public.stock_delete_bill_draft((v_s->>'id')::uuid, (v_s->>'version')::bigint, v_id) is not null, 'delete replay');
  perform pg_temp.ok(pg_temp.q(format($q$select count(*) from private.stock_bills b full join private.stock_bill_lines l on l.bill_id = b.id where b.id = %L or l.bill_id = %L$q$, v_s->>'id', v_s->>'id'))::int = 0, 'delete removes bill and lines');
  perform pg_temp.expect_error(format($q$select public.stock_delete_bill_draft(%L, 2, gen_random_uuid())$q$, v_s->>'id'), '42501', 'bill_unavailable');
  -- a confirmed bill is not a draft
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000002', 'V-2', pg_temp.today(), 'none'), v_ok);
  v_r := pg_temp.confirm(v_s);
  perform pg_temp.ok(v_r->>'number' ~ ('^BKP-PB' || right(((extract(year from now() at time zone 'Asia/Bangkok')::int) + 543)::text, 2) || '-[0-9]{4,}$'), 'PB number format');
  v_id := gen_random_uuid();
  perform pg_temp.expect_error(format($q$select public.stock_delete_bill_draft(%L, 2, gen_random_uuid())$q$, v_s->>'id'), '22023', 'bill_not_draft');
  perform pg_temp.expect_error(format($q$select public.stock_confirm_bill(%L, 2, false, null, null, gen_random_uuid())$q$, v_s->>'id'), '22023', 'bill_not_draft');
  perform pg_temp.expect_error(format($q$select public.stock_save_bill_draft(%L, 2, %L::jsonb, %L::jsonb, gen_random_uuid())$q$, v_s->>'id', v_h, v_ok), '22023', 'bill_not_draft');
  -- confirm replay returns the same number and creates nothing more
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000002', 'V-3', pg_temp.today(), 'none'), v_ok);
  v_id := gen_random_uuid();
  v_r := public.stock_confirm_bill((v_s->>'id')::uuid, (v_s->>'version')::bigint, false, null, null, v_id);
  perform pg_temp.ok(public.stock_confirm_bill((v_s->>'id')::uuid, (v_s->>'version')::bigint, false, null, null, v_id) = v_r, 'confirm replay returns the same result');
  perform pg_temp.ok(pg_temp.q(format($q$select count(*) from private.stock_lots lo join private.stock_bill_lines l on l.id = lo.bill_line_id where l.bill_id = %L$q$, v_s->>'id'))::int = 1, 'replay creates one Lot only');
  perform pg_temp.expect_error(format($q$select public.stock_confirm_bill(%L, %s, true, null, null, %L)$q$, v_s->>'id', v_s->>'version', v_id), '22023', 'request_conflict');
  reset role;
end $$;

-- Gates.
do $$ declare v_s jsonb; v_r jsonb; v_ok jsonb := jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '10000'));
  v_p3 jsonb := jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '10000', '96600000-0000-4000-a000-000000000003'));
begin
  set local role authenticated;
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  -- incomplete header and empty bill
  v_s := public.stock_save_bill_draft(null, null, '{}'::jsonb, v_ok, gen_random_uuid());
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb)$q$, v_s), '22023', 'invalid_bill');
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'G-1', pg_temp.today(), 'none'), '[]'::jsonb);
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb)$q$, v_s), '22023', 'empty_bill');
  -- opening required
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'G-2', pg_temp.today(), 'none'), v_ok);
  reset role;
  update private.stock_settings set opening_confirmed_at = null where id;
  set local role authenticated;
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb)$q$, v_s), '22023', 'opening_required');
  reset role;
  update private.stock_settings set opening_confirmed_at = now() where id;
  -- a future bill date (set behind the RPC) and an inactive supplier at confirm
  update private.stock_bills set bill_date = (now() at time zone 'Asia/Bangkok')::date + 1 where id = (v_s->>'id')::uuid;
  set local role authenticated;
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb)$q$, v_s), '22023', 'invalid_bill_date');
  reset role;
  update private.stock_bills set bill_date = (now() at time zone 'Asia/Bangkok')::date, supplier_id = '96400000-0000-4000-a000-000000000003' where id = (v_s->>'id')::uuid;
  set local role authenticated;
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb)$q$, v_s), '22023', 'invalid_bill_supplier');
  reset role;
  -- a plot of another Project, set behind the RPC
  set local role authenticated;
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'G-3', pg_temp.today(), 'none'),
    jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '100', '96600000-0000-4000-a000-000000000001', '96700000-0000-4000-a000-000000000001')));
  reset role;
  update private.stock_bill_lines set plot_id = '96700000-0000-4000-a000-000000000002' where bill_id = (v_s->>'id')::uuid;
  set local role authenticated;
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb)$q$, v_s), '22023', 'invalid_plot');

  -- cancelled Project (cancelled ten days ago): only the Executive, with a reason, for a bill dated on or before the cancel date
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000002');
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'G-4', ((now() at time zone 'Asia/Bangkok')::date - 20)::text, 'none'), v_p3);
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb, false, 'late')$q$, v_s), '22023', 'project_cancelled');
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000002');
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb)$q$, v_s), '22023', 'project_cancelled');
  v_r := pg_temp.confirm(v_s, false, 'late bill');
  perform pg_temp.ok(public.stock_bill((v_s->>'id')::uuid)->>'late_post_reason' = 'late bill', 'late reason stored');
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'G-5', ((now() at time zone 'Asia/Bangkok')::date - 2)::text, 'none'), v_p3);
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb, false, 'late bill')$q$, v_s), '22023', 'project_cancelled');

  -- duplicates: same supplier and normalised number
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'DUP-1', pg_temp.today(), 'none'), v_ok);
  perform pg_temp.confirm(v_s);
  perform pg_temp.ok(jsonb_array_length(public.stock_check_duplicate('96400000-0000-4000-a000-000000000001', ' dup 1/')) = 1, 'duplicate check finds the normalised match');
  perform pg_temp.ok(jsonb_array_length(public.stock_check_duplicate('96400000-0000-4000-a000-000000000002', 'DUP-1')) = 0, 'another supplier is no duplicate');
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'dup 1', pg_temp.today(), 'none'), v_ok);
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb)$q$, v_s), '22023', 'duplicate_supplier_bill');
  perform pg_temp.confirm(v_s, true);
  perform pg_temp.ok((public.stock_bill((v_s->>'id')::uuid)->>'duplicate_acknowledged')::boolean, 'acknowledgement stored');
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000002', 'DUP-1', pg_temp.today(), 'none'), v_ok);
  perform pg_temp.confirm(v_s);
  reset role;
end $$;

-- VAT default from the supplier's latest confirmed, non-reversed bill (ADR 0069).
do $$ declare v_s jsonb; v_d jsonb;
begin
  set local role authenticated;
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'D-1', pg_temp.today(), 'added', '7'),
    jsonb_build_array(pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '10000')));
  perform pg_temp.confirm(v_s);
  -- one transaction gives every bill the same confirmed_at; make this one the latest
  reset role;
  update private.stock_bills set confirmed_at = now() + interval '1 hour' where id = (v_s->>'id')::uuid;
  set local role authenticated;
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  v_d := public.stock_supplier_vat_default('96400000-0000-4000-a000-000000000001');
  perform pg_temp.ok(v_d->>'vat_mode' = 'added' and v_d->>'number' is not null, 'default is the latest bill mode');
  perform pg_temp.ok(public.stock_supplier_vat_default('96400000-0000-4000-a000-000000000003') is null, 'no bills, no default');
  reset role;
  update private.stock_bills set reversed_at = now(), reversed_by = '96000000-0000-4000-a000-000000000002', reversal_reason = 'fixture'
    where id = (v_s->>'id')::uuid;
  set local role authenticated;
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  perform pg_temp.ok(public.stock_supplier_vat_default('96400000-0000-4000-a000-000000000001')->>'vat_mode' <> 'added'
    or (public.stock_supplier_vat_default('96400000-0000-4000-a000-000000000001')->>'number') <> (public.stock_bill((v_s->>'id')::uuid)->>'number'), 'reversed bill is skipped');
  reset role;
end $$;

-- Cut-over: a bill dated before 2026-11-01.
do $$ declare v_s jsonb; v_lines jsonb; v_h jsonb := pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'C-1', '2026-10-20', 'none');
  v_l jsonb := jsonb_build_array(
    pg_temp.mat('96300000-0000-4000-a000-000000000001', '2', '100000'),
    pg_temp.mat('96300000-0000-4000-a000-000000000001', '3', '100000', '96600000-0000-4000-a000-000000000001'),
    pg_temp.exp('96500000-0000-4000-a000-000000000002', '1', '500000'),
    pg_temp.disc('1000'),
    pg_temp.disc('500', '96600000-0000-4000-a000-000000000001'));
begin
  set local role authenticated;
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  v_s := pg_temp.save(v_h, v_l);
  -- a non-Executive override and an invalid one
  v_lines := public.stock_bill((v_s->>'id')::uuid)->'lines';
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb, false, null, %L::jsonb)$q$, v_s,
    jsonb_build_array(jsonb_build_object('line_id', v_lines->0->>'id', 'reason', 'goods came later'))), '42501', 'executive_required');
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000002');
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb, false, null, %L::jsonb)$q$, v_s,
    jsonb_build_array(jsonb_build_object('line_id', v_lines->1->>'id', 'reason', 'x'))), '22023', 'invalid_override');
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb, false, null, %L::jsonb)$q$, v_s,
    jsonb_build_array(jsonb_build_object('line_id', v_lines->2->>'id', 'reason', 'x'))), '22023', 'invalid_override');
  perform pg_temp.expect_error(format($q$select pg_temp.confirm(%L::jsonb, false, null, %L::jsonb)$q$, v_s,
    jsonb_build_array(jsonb_build_object('line_id', v_lines->0->>'id', 'reason', ' '))), '22023', 'invalid_reason');
  -- no override: warehouse material and warehouse discount are excluded
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  perform pg_temp.confirm(v_s);
  v_lines := public.stock_bill((v_s->>'id')::uuid)->'lines';
  perform pg_temp.ok(v_lines->0->>'posting' = 'excluded_pre_cutover' and v_lines->1->>'posting' = 'posted' and v_lines->2->>'posting' = 'posted'
    and v_lines->3->>'posting' = 'excluded_pre_cutover' and v_lines->4->>'posting' = 'posted', 'cut-over postings');
  perform pg_temp.ok(pg_temp.q(format($q$select count(*) from private.stock_lots lo join private.stock_bill_lines l on l.id = lo.bill_line_id where l.bill_id = %L$q$, v_s->>'id'))::int = 1, 'only the Project material makes a Lot');
  perform pg_temp.ok(pg_temp.q(format($q$select count(*) from private.stock_cost_rows where bill_id = %L$q$, v_s->>'id'))::int = 3, 'material, expense and Project discount post; excluded lines do not');
  -- Executive override posts the warehouse line as a Lot
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000001', 'C-2', '2026-10-20', 'none'), v_l);
  v_lines := public.stock_bill((v_s->>'id')::uuid)->'lines';
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000002');
  perform pg_temp.confirm(v_s, false, null, jsonb_build_array(jsonb_build_object('line_id', v_lines->0->>'id', 'reason', 'goods came after the count')));
  v_lines := public.stock_bill((v_s->>'id')::uuid)->'lines';
  perform pg_temp.ok(v_lines->0->>'posting' = 'posted' and v_lines->0->>'exclusion_override_reason' = 'goods came after the count', 'override posts the line');
  perform pg_temp.ok(pg_temp.q(format($q$select open_qty::text from private.stock_lots lo join private.stock_bill_lines l on l.id = lo.bill_line_id where l.bill_id = %L and l.line_no = 1$q$, v_s->>'id')) = '2.000', 'overridden warehouse Lot is open');
  reset role;
end $$;

-- Posting: one bill over two Projects and the warehouse.
do $$ declare v_s jsonb; v_b jsonb; v_inv text; v_yy text := right(((extract(year from now() at time zone 'Asia/Bangkok')::int) + 543)::text, 2);
  v_l jsonb := jsonb_build_array(
    pg_temp.mat('96300000-0000-4000-a000-000000000001', '5', '2000000'),
    pg_temp.mat('96300000-0000-4000-a000-000000000002', '2.5', '1234567', '96600000-0000-4000-a000-000000000001', '96700000-0000-4000-a000-000000000001'),
    pg_temp.mat('96300000-0000-4000-a000-000000000001', '4', '2000000', '96600000-0000-4000-a000-000000000002'),
    pg_temp.mat('96300000-0000-4000-a000-000000000001', '1', '1500000', '96600000-0000-4000-a000-000000000001'),
    pg_temp.exp('96500000-0000-4000-a000-000000000002', '1', '5000000'),
    pg_temp.exp('96500000-0000-4000-a000-000000000002', '1', '1000000', '96600000-0000-4000-a000-000000000001'),
    pg_temp.disc('5000'),
    pg_temp.disc('1000', '96600000-0000-4000-a000-000000000002'));
begin
  set local role authenticated;
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  v_s := pg_temp.save(pg_temp.hdr('96400000-0000-4000-a000-000000000002', 'P-1', pg_temp.today(), 'added'), v_l);
  v_inv := public.stock_bill((v_s->>'id')::uuid)#>>'{totals,computed_vat_cents}';
  v_s := public.stock_save_bill_draft((v_s->>'id')::uuid, (v_s->>'version')::bigint,
    pg_temp.hdr('96400000-0000-4000-a000-000000000002', 'P-1', pg_temp.today(), 'added', v_inv), v_l, gen_random_uuid());
  perform pg_temp.confirm(v_s);
  v_b := public.stock_bill((v_s->>'id')::uuid);
  perform pg_temp.ok(v_b->>'state' = 'confirmed' and v_b->>'number' ~ ('^BKP-PB' || v_yy || '-[0-9]{4,}$'), 'confirmed with a PB number');
  perform pg_temp.ok(jsonb_array_length(v_b#>'{effects,lots}') = 4, 'one Lot per material line');
  perform pg_temp.ok(jsonb_array_length(v_b#>'{effects,slips}') = 2, 'one slip per Project');
  perform pg_temp.ok(v_b#>>'{effects,slips,0,number}' ~ ('^BKP-RQ' || v_yy || '-[0-9]{4,}$'), 'RQ number format');
  perform pg_temp.ok(jsonb_array_length(v_b#>'{effects,slips,0,lines}') = 2 or jsonb_array_length(v_b#>'{effects,slips,1,lines}') = 2, 'P1 slip carries both its materials');
  perform pg_temp.ok((v_b#>>'{totals,difference_cents}') = '0', 'bill VAT equals the invoice');
  reset role;
  perform pg_temp.ok(pg_temp.q(format($q$select count(*) from private.stock_lots lo join private.stock_bill_lines l on l.id = lo.bill_line_id
    where l.bill_id = %L and l.project_id is null and lo.open_qty = lo.quantity and lo.open_pre_vat_cents = lo.pre_vat_cents$q$, v_s->>'id'))::int = 1, 'warehouse Lot is open');
  perform pg_temp.ok(pg_temp.q(format($q$select count(*) from private.stock_lots lo join private.stock_bill_lines l on l.id = lo.bill_line_id
    where l.bill_id = %L and l.project_id is not null and lo.open_qty = 0 and lo.open_pre_vat_cents = 0 and lo.open_vat_cents = 0$q$, v_s->>'id'))::int = 3, 'Project Lots are fully issued');
  perform pg_temp.ok(pg_temp.q(format($q$select sum(c.pre_vat_cents + c.vat_cents * 1000000)::text from private.stock_cost_rows c where c.bill_id = %L and c.kind = 'material_stock'$q$, v_s->>'id'))
    = pg_temp.q(format($q$select sum(lo.pre_vat_cents + lo.vat_cents * 1000000)::text from private.stock_lots lo join private.stock_bill_lines l on l.id = lo.bill_line_id where l.bill_id = %L and l.project_id is not null$q$, v_s->>'id')),
    'material_stock cost rows equal the Project Lots');
  perform pg_temp.ok(pg_temp.q(format($q$select count(*) from private.stock_cost_rows where bill_id = %L and kind = 'expense'$q$, v_s->>'id'))::int = 4, 'expense and discount lines post expense rows');
  perform pg_temp.ok(pg_temp.q(format($q$select count(*) from private.stock_cost_rows where bill_id = %L and kind = 'expense' and pre_vat_cents < 0 and project_id is null$q$, v_s->>'id'))::int = 1, 'warehouse discount row is negative');
  perform pg_temp.ok(pg_temp.q(format($q$select count(*) from private.stock_cost_rows where bill_id = %L and kind = 'expense' and pre_vat_cents < 0 and project_id is not null$q$, v_s->>'id'))::int = 1, 'Project discount row is negative');
  perform pg_temp.ok(pg_temp.q(format($q$select count(*) from private.stock_lots lo join private.stock_bill_lines l on l.id = lo.bill_line_id where l.bill_id = %L and l.kind <> 'material'$q$, v_s->>'id'))::int = 0, 'expense and discount lines make no Lot');

  -- lists: filters, and no amounts without cost_view
  set local role authenticated;
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000006');
  v_b := public.stock_bills(null, 'P-1', null);
  perform pg_temp.ok(jsonb_array_length(v_b->'bills') >= 1 and not (v_b->'bills'->0 ? 'total_cents') and (v_b->>'opening_confirmed')::boolean, 'view-only list has no totals');
  v_b := public.stock_bill((v_s->>'id')::uuid);
  perform pg_temp.ok(not (v_b ? 'invoice_vat_cents') and v_b->'totals' = 'null'::jsonb and not (v_b->'lines'->0 ? 'unit_price_centi') and not (v_b->'lines'->0 ? 'pre_vat_cents'), 'view-only bill has no amounts');
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000003');
  v_b := public.stock_bills(date_trunc('month', now() at time zone 'Asia/Bangkok')::date, null, '96400000-0000-4000-a000-000000000002');
  perform pg_temp.ok(jsonb_array_length(v_b->'bills') >= 1 and v_b->'bills'->0 ? 'total_cents', 'month and supplier filters, totals with cost_view');
  perform pg_temp.ok(jsonb_array_length(public.stock_bills('2020-01-01', null, null)->'bills') = 0, 'a month without bills is empty');
  reset role;
end $$;

-- Product lock (B4 shortcut closed): the Product posted above has Lots (quantity 2.5 for the 3-decimal one).
do $$ declare v_ver bigint;
begin
  set local role authenticated;
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000002');
  v_ver := pg_temp.q($q$select version from private.stock_products where id = '96300000-0000-4000-a000-000000000002'$q$)::bigint;
  perform pg_temp.expect_error(format($q$select public.stock_save_product('96300000-0000-4000-a000-000000000002', 'x', '96200000-0000-4000-a000-000000000002', 3, true, %s, gen_random_uuid())$q$, v_ver), '22023', 'product_unit_locked');
  perform pg_temp.expect_error(format($q$select public.stock_save_product('96300000-0000-4000-a000-000000000002', 'x', '96200000-0000-4000-a000-000000000001', 0, true, %s, gen_random_uuid())$q$, v_ver), '22023', 'qty_decimals_locked');
  perform public.stock_save_product('96300000-0000-4000-a000-000000000002', 'Bills three decimals renamed', '96200000-0000-4000-a000-000000000001', 1, true, v_ver, gen_random_uuid());
  -- a Product with no Lot still changes unit
  perform public.stock_save_product('96300000-0000-4000-a000-000000000004', 'Bills no lots', '96200000-0000-4000-a000-000000000002', 0, true,
    pg_temp.q($q$select version from private.stock_products where id = '96300000-0000-4000-a000-000000000004'$q$)::bigint, gen_random_uuid());
  reset role;
end $$;

select 'PASS: Stock bills: privileges, grant dependency, money (accountant values, VAT difference, 1-baht ceiling, rate copied), validation, replay and stale, gates (opening, date, cancelled Project, plot, duplicate), cut-over exclusion and Executive override, posting (Lots, slips, cost rows, numbers), amounts hidden without cost_view, product lock';
rollback;

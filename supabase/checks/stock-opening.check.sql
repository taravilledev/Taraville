-- Disposable local PostgreSQL ONLY, after all migrations (supabase migration up on the local stack).
-- No remote execution. Fixtures and mutations roll back. The stock_settings singleton and any existing counts are reset INSIDE the transaction only.
-- BKP Stock MVP B8: stock settings (cut-over, VAT rate), the opening count and its Lots.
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
-- Reads a private table while the session role is authenticated.
create function pg_temp.q(p_sql text) returns text language plpgsql security definer as $$
declare v_out text;
begin execute p_sql into v_out; return v_out; end $$;

-- 1 Sale, 2 Executive, 3 Staff with every Stock capability, 4 Executive deactivated.
insert into auth.users(id) values
 ('98000000-0000-4000-a000-000000000001'), ('98000000-0000-4000-a000-000000000002'),
 ('98000000-0000-4000-a000-000000000003'), ('98000000-0000-4000-a000-000000000004');
insert into public.staff(id, full_name, role, is_active) values
 ('98000000-0000-4000-a000-000000000001', 'Stock opening Sale', 'sale', true),
 ('98000000-0000-4000-a000-000000000002', 'Stock opening Executive', 'executive', true),
 ('98000000-0000-4000-a000-000000000003', 'Stock opening Staff', 'sale', true),
 ('98000000-0000-4000-a000-000000000004', 'Stock opening Executive inactive', 'executive', false)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
-- ADR 0080: Staff (stored 'sale') holds every default grant. These fixtures model people with no grants: switch every action off,
-- then each case below enables only what it tests.
insert into private.sales_capabilities(staff_id, action, enabled, scope, changed_by)
select s.id, a, false, 'all', s.id from public.staff s cross join unnest(array['case.view','case.create','case.edit','financial.view','financial.prepare','financial.confirm','receipt.issue','receipt.cancel','refund.request','refund.approve','refund.pay','contract.sign','contract.amend','contract.cancel','billing.issue','acceptance.record','catalog.manage','stock.view','stock.cost_view','stock.receive','stock.issue','stock.product.maintain','stock.supplier.maintain','stock.project.maintain','website.manage']) a
where s.role = 'sale' and s.id::text like '98000000-%'
on conflict (staff_id, action) do update set enabled = false, scope = 'all';


-- Clean slate inside this transaction only: the local database is shared and these singletons may hold other runs' data.
-- B5a: bills, slips and cost rows reference Lots; clear them first (rolled back with everything else).
delete from private.stock_cost_rows;
delete from private.stock_slip_lines;
delete from private.stock_slips;
delete from private.stock_lots;
delete from private.stock_bill_lines;
delete from private.stock_bills;
delete from private.stock_opening_lines;
delete from private.stock_openings;
update private.stock_settings set cutover_date = null, vat_rate_bp = 700, opening_confirmed_at = null, cutover_locked_at = null, version = 1;
-- This session does not load safeupdate (PostgREST sessions do, and LOAD is refused here), so an UPDATE without WHERE passes here
-- but fails over HTTP. scripts/stock-foundation.check.mts covers that for the settings writes.

insert into private.stock_units (id, label) values ('98200000-0000-4000-a000-000000000001', 'fixture opening unit');
insert into private.stock_products (id, name, unit_id, qty_decimals, is_active, created_by) values
 ('98300000-0000-4000-a000-000000000001', 'Opening whole', '98200000-0000-4000-a000-000000000001', 0, true, '98000000-0000-4000-a000-000000000002'),
 ('98300000-0000-4000-a000-000000000002', 'Opening three decimals', '98200000-0000-4000-a000-000000000001', 3, true, '98000000-0000-4000-a000-000000000002'),
 ('98300000-0000-4000-a000-000000000003', 'Opening inactive', '98200000-0000-4000-a000-000000000001', 0, false, '98000000-0000-4000-a000-000000000002'),
 ('98300000-0000-4000-a000-000000000004', 'Opening second whole', '98200000-0000-4000-a000-000000000001', 0, true, '98000000-0000-4000-a000-000000000002');

-- Table shape and privileges.
do $$ declare v_sig text;
begin
  foreach v_sig in array array['stock_set_cutover(date,bigint,uuid)', 'stock_set_vat_rate(integer,bigint,uuid)',
    'stock_save_opening_draft(uuid,bigint,jsonb,uuid)', 'stock_confirm_opening(uuid,bigint,uuid,text,uuid)', 'stock_opening_state()'] loop
    if has_function_privilege('anon', 'public.' || v_sig, 'EXECUTE') or has_function_privilege('public', 'public.' || v_sig, 'EXECUTE')
      or has_function_privilege('anon', 'private.' || v_sig, 'EXECUTE') or has_function_privilege('public', 'private.' || v_sig, 'EXECUTE') then
      raise exception '% must not be executable by anon or public', v_sig;
    end if;
    if not has_function_privilege('authenticated', 'public.' || v_sig, 'EXECUTE') or not has_function_privilege('authenticated', 'private.' || v_sig, 'EXECUTE') then
      raise exception '% must be executable by authenticated', v_sig;
    end if;
  end loop;
  if has_function_privilege('anon', 'private.stock_opening_json(uuid)', 'EXECUTE') or has_function_privilege('authenticated', 'private.stock_opening_json(uuid)', 'EXECUTE')
    or has_function_privilege('public', 'private.stock_opening_json(uuid)', 'EXECUTE') then
    raise exception 'The internal count helper must not be executable by any API role';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in
    ('stock_set_cutover', 'stock_set_vat_rate', 'stock_save_opening_draft', 'stock_confirm_opening', 'stock_opening_state') and p.prosecdef) then
    raise exception 'Public wrappers must be security invoker';
  end if;
  if has_table_privilege('authenticated', 'private.stock_settings', 'SELECT') or has_table_privilege('anon', 'private.stock_settings', 'SELECT')
    or has_table_privilege('authenticated', 'private.stock_openings', 'SELECT') or has_table_privilege('authenticated', 'private.stock_openings', 'INSERT')
    or has_table_privilege('authenticated', 'private.stock_opening_lines', 'SELECT') or has_table_privilege('authenticated', 'private.stock_lots', 'SELECT')
    or has_table_privilege('authenticated', 'private.stock_lots', 'UPDATE') then
    raise exception 'API roles must not touch the opening tables';
  end if;
  if (select count(*) from private.stock_settings) <> 1 then raise exception 'stock_settings must hold exactly one row'; end if;
  -- the singleton and the table CHECKs themselves, for a caller that bypasses the RPC
  perform pg_temp.expect_error($q$insert into private.stock_settings (id) values (false)$q$, '23514');
  perform pg_temp.expect_error($q$insert into private.stock_settings (id) values (true)$q$, '23505');
  perform pg_temp.expect_error($q$update private.stock_settings set vat_rate_bp = 10001$q$, '23514');
  perform pg_temp.expect_error($q$update private.stock_settings set vat_rate_bp = -1$q$, '23514');
end $$;

-- Grants: the staff fixture gets every Stock capability, so only the Executive role check can refuse it.
set local role authenticated;
select pg_temp.as_user('98000000-0000-4000-a000-000000000002');
select public.sales_set_capability('98000000-0000-4000-a000-000000000003', c, 'all', true, gen_random_uuid())
from unnest(array['stock.view', 'stock.cost_view', 'stock.receive', 'stock.issue', 'stock.product.maintain', 'stock.supplier.maintain', 'stock.project.maintain']) c;
reset role;

-- Anon cannot call anything.
do $$ declare v_sig text;
begin
  set local role anon;
  perform pg_temp.expect_error($q$select public.stock_opening_state()$q$, '42501');
  perform pg_temp.expect_error($q$select public.stock_set_cutover('2026-12-01', 1, gen_random_uuid())$q$, '42501');
  reset role;
end $$;

-- Sale, Staff (every capability) and a deactivated Executive are refused every new RPC.
do $$ declare v_actor text; v_sql text; v_code text;
begin
  set local role authenticated;
  foreach v_actor in array array['98000000-0000-4000-a000-000000000001', '98000000-0000-4000-a000-000000000003', '98000000-0000-4000-a000-000000000004'] loop
    perform pg_temp.as_user(v_actor);
    v_code := case when v_actor = '98000000-0000-4000-a000-000000000004' then 'active_staff_required' else 'executive_required' end;
    foreach v_sql in array array[
      $q$select public.stock_opening_state()$q$,
      $q$select public.stock_set_cutover('2026-12-01', 1, gen_random_uuid())$q$,
      $q$select public.stock_set_vat_rate(700, 1, gen_random_uuid())$q$,
      $q$select public.stock_save_opening_draft(null, null, '[]'::jsonb, gen_random_uuid())$q$,
      $q$select public.stock_confirm_opening(gen_random_uuid(), 1, null, null, gen_random_uuid())$q$] loop
      perform pg_temp.expect_error(v_sql, '42501', v_code);
    end loop;
  end loop;
  reset role;
  if (select count(*) from private.stock_openings) <> 0 then raise exception 'A refused actor must not create a count'; end if;
end $$;

-- Executive: initial state, drafts and their validation.
set local role authenticated;
select pg_temp.as_user('98000000-0000-4000-a000-000000000002');
do $$ declare
  v_s jsonb; v_r jsonb; v_id uuid; v_ver bigint; v_n bigint;
  v_p1 constant text := '98300000-0000-4000-a000-000000000001';
  v_p2 constant text := '98300000-0000-4000-a000-000000000002';
  v_pin constant text := '98300000-0000-4000-a000-000000000003';
  v_p4 constant text := '98300000-0000-4000-a000-000000000004';
begin
  v_s := public.stock_opening_state();
  if v_s->'confirmed' <> 'null'::jsonb or v_s->'draft' <> 'null'::jsonb or (v_s#>>'{settings,vat_rate_bp}')::int <> 700
    or v_s#>'{settings,cutover_date}' <> 'null'::jsonb or (v_s#>>'{settings,version}')::bigint <> 1 then
    raise exception 'Initial state wrong: %', v_s;
  end if;

  -- an empty draft saves
  v_r := public.stock_save_opening_draft(null, null, '[]'::jsonb, '98100000-0000-4000-a000-000000000001');
  v_id := (v_r->>'id')::uuid;
  if (v_r->>'version')::bigint <> 1 then raise exception 'New draft is version 1: %', v_r; end if;
  if public.stock_save_opening_draft(null, null, '[]'::jsonb, '98100000-0000-4000-a000-000000000001') is distinct from v_r then
    raise exception 'Draft replay must return the same result';
  end if;
  if pg_temp.q($q$select count(*) from private.stock_openings$q$)::int <> 1 then raise exception 'Replay must not create a second draft'; end if;
  -- a second draft is refused
  perform pg_temp.expect_error($q$select public.stock_save_opening_draft(null, null, '[]'::jsonb, gen_random_uuid())$q$, '22023', 'opening_draft_exists');
  perform pg_temp.expect_error($q$select public.stock_save_opening_draft(gen_random_uuid(), 1, '[]'::jsonb, gen_random_uuid())$q$, '42501', 'opening_unavailable');
  perform pg_temp.expect_error($q$select public.stock_save_opening_draft(null, null, '[]'::jsonb, null)$q$, '22023', 'request_id_required');

  -- validation: each failure leaves the draft untouched
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, 1, '{}'::jsonb, gen_random_uuid())$q$, v_id), '22023', 'invalid_opening_lines');
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, 1, '[1]'::jsonb, gen_random_uuid())$q$, v_id), '22023', 'invalid_opening_lines');
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, 1, '[{"quantity":"1"}]'::jsonb, gen_random_uuid())$q$, v_id), '22023', 'invalid_opening_product');
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, 1, '[{"product_id":"not-a-uuid","quantity":"1"}]'::jsonb, gen_random_uuid())$q$, v_id), '22023', 'invalid_opening_product');
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, 1, %L::jsonb, gen_random_uuid())$q$, v_id,
    jsonb_build_array(jsonb_build_object('product_id', gen_random_uuid(), 'quantity', '1'))), '22023', 'invalid_opening_product');
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, 1, %L::jsonb, gen_random_uuid())$q$, v_id,
    jsonb_build_array(jsonb_build_object('product_id', v_pin, 'quantity', '1', 'pre_vat_cents', '100'))), '22023', 'invalid_opening_product');
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, 1, %L::jsonb, gen_random_uuid())$q$, v_id,
    jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', '1'), jsonb_build_object('product_id', v_p1, 'quantity', '2'))), '22023', 'duplicate_opening_product');
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, 1, %L::jsonb, gen_random_uuid())$q$, v_id,
    jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', '1.5'))), '22023', 'invalid_quantity');
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, 1, %L::jsonb, gen_random_uuid())$q$, v_id,
    jsonb_build_array(jsonb_build_object('product_id', v_p2, 'quantity', '1.2345'))), '22023', 'invalid_quantity');
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, 1, %L::jsonb, gen_random_uuid())$q$, v_id,
    jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', '0'))), '22023', 'invalid_quantity');
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, 1, %L::jsonb, gen_random_uuid())$q$, v_id,
    jsonb_build_array(jsonb_build_object('product_id', v_p2, 'quantity', '0.000'))), '22023', 'invalid_quantity');
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, 1, %L::jsonb, gen_random_uuid())$q$, v_id,
    jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', '-1'))), '22023', 'invalid_quantity');
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, 1, %L::jsonb, gen_random_uuid())$q$, v_id,
    jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', null))), '22023', 'invalid_quantity');
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, 1, %L::jsonb, gen_random_uuid())$q$, v_id,
    jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', '1', 'pre_vat_cents', 'abc'))), '22023', 'invalid_money');
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, 1, %L::jsonb, gen_random_uuid())$q$, v_id,
    jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', '1', 'pre_vat_cents', '-5'))), '22023', 'invalid_money');
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, 1, %L::jsonb, gen_random_uuid())$q$, v_id,
    jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', '1', 'pre_vat_cents', '100', 'vat_cents', '7.5'))), '22023', 'invalid_money');
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, 1, %L::jsonb, gen_random_uuid())$q$, v_id,
    jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', '1', 'pre_vat_cents', repeat('9', 16)))), '22023', 'invalid_money');
  -- stale version
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, 99, '[]'::jsonb, gen_random_uuid())$q$, v_id), 'PT409', 'stale_opening');
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, null, '[]'::jsonb, gen_random_uuid())$q$, v_id), 'PT409', 'stale_opening');
  if (select (public.stock_opening_state()#>>'{draft,version}')::bigint) <> 1 then raise exception 'Failed saves must not bump the draft version'; end if;

  -- a real save: two lines, one with a null cost; the replace-all rewrites on the next save
  v_r := public.stock_save_opening_draft(v_id, 1, jsonb_build_array(
    jsonb_build_object('product_id', v_p1, 'quantity', '5', 'pre_vat_cents', '10000', 'vat_cents', '700'),
    jsonb_build_object('product_id', v_p2, 'quantity', '2.5')), gen_random_uuid());
  if (v_r->>'version')::bigint <> 2 or (v_r->>'id')::uuid <> v_id then raise exception 'Save result wrong: %', v_r; end if;
  v_s := public.stock_opening_state();
  if (v_s#>>'{draft,line_count}')::int <> 2 or v_s#>>'{draft,number}' is not null or v_s#>>'{draft,pre_vat_total}' <> '10000'
    or v_s#>>'{draft,vat_total}' <> '700' or v_s#>>'{draft,lines,0,quantity}' <> '5.000' or v_s#>>'{draft,lines,1,pre_vat_cents}' is not null
    or v_s#>>'{draft,lines,1,vat_cents}' <> '0' or v_s#>>'{draft,lines,0,unit_label}' <> 'fixture opening unit' then
    raise exception 'Draft read-back wrong: %', v_s->'draft';
  end if;
  if pg_temp.q($q$select string_agg(line_no::text || ':' || product_id::text, ',' order by line_no) from private.stock_opening_lines$q$)
    <> '1:' || v_p1 || ',2:' || v_p2 then raise exception 'line_no must follow array position'; end if;
  -- the first draft is still the only one
  if pg_temp.q($q$select count(*) from private.stock_openings$q$)::int <> 1 then raise exception 'Exactly one draft expected'; end if;
end $$;

-- Confirm without a cut-over date.
do $$ declare v_id uuid; v_ver bigint;
begin
  select (public.stock_opening_state()#>>'{draft,id}')::uuid, (public.stock_opening_state()#>>'{draft,version}')::bigint into v_id, v_ver;
  perform pg_temp.expect_error(format($q$select public.stock_confirm_opening(%L, %s, null, null, gen_random_uuid())$q$, v_id, v_ver), '22023', 'cutover_required');
end $$;

-- Settings: cut-over date and VAT rate.
do $$ declare v_r jsonb; v_req uuid := '98100000-0000-4000-a000-000000000002'; v_n int; v_s jsonb;
begin
  perform pg_temp.expect_error($q$select public.stock_set_cutover(null, 1, gen_random_uuid())$q$, '22023', 'invalid_cutover');
  perform pg_temp.expect_error($q$select public.stock_set_cutover('2026-12-01', 5, gen_random_uuid())$q$, 'PT409', 'stale_settings');
  perform pg_temp.expect_error($q$select public.stock_set_cutover('2026-12-01', 1, null)$q$, '22023', 'request_id_required');
  v_n := pg_temp.q($q$select count(*) from private.sales_events where action = 'stock.settings.cutover'$q$)::int;
  v_r := public.stock_set_cutover('2026-12-01', 1, v_req);
  if (v_r->>'version')::bigint <> 2 then raise exception 'Cut-over result wrong: %', v_r; end if;
  v_s := public.stock_opening_state();
  if v_s#>>'{settings,cutover_date}' <> '2026-12-01' or (v_s#>>'{settings,version}')::bigint <> 2 then raise exception 'Cut-over not read back: %', v_s; end if;
  if public.stock_set_cutover('2026-12-01', 1, v_req) is distinct from v_r then raise exception 'Cut-over replay must return the same result'; end if;
  if pg_temp.q($q$select count(*) from private.sales_events where action = 'stock.settings.cutover'$q$)::int <> v_n + 1 then
    raise exception 'Replay must not write a second audit row';
  end if;
  perform pg_temp.expect_error(format($q$select public.stock_set_cutover('2026-12-02', 1, %L)$q$, v_req), '22023', 'request_conflict');
  -- no first-of-month rule: any date, while unlocked, may be set again
  perform public.stock_set_cutover('2026-12-15', 2, gen_random_uuid());
  perform public.stock_set_cutover('2026-12-01', 3, gen_random_uuid());

  -- VAT 700 -> 1000 -> 700
  v_r := public.stock_set_vat_rate(1000, 4, '98100000-0000-4000-a000-000000000003');
  if (public.stock_opening_state()#>>'{settings,vat_rate_bp}')::int <> 1000 or (v_r->>'version')::bigint <> 5 then raise exception 'VAT 1000 not applied: %', v_r; end if;
  v_n := pg_temp.q($q$select count(*) from private.sales_events where action = 'stock.settings.vat_rate'$q$)::int;
  if public.stock_set_vat_rate(1000, 4, '98100000-0000-4000-a000-000000000003') is distinct from v_r then raise exception 'VAT replay must return the same result'; end if;
  if pg_temp.q($q$select count(*) from private.sales_events where action = 'stock.settings.vat_rate'$q$)::int <> v_n then raise exception 'VAT replay wrote a second audit row'; end if;
  perform pg_temp.expect_error($q$select public.stock_set_vat_rate(700, 4, '98100000-0000-4000-a000-000000000003')$q$, '22023', 'request_conflict');
  perform pg_temp.expect_error($q$select public.stock_set_vat_rate(700, 4, gen_random_uuid())$q$, 'PT409', 'stale_settings');
  perform pg_temp.expect_error($q$select public.stock_set_vat_rate(10001, 5, gen_random_uuid())$q$, '22023', 'invalid_vat_rate');
  perform pg_temp.expect_error($q$select public.stock_set_vat_rate(-1, 5, gen_random_uuid())$q$, '22023', 'invalid_vat_rate');
  perform pg_temp.expect_error($q$select public.stock_set_vat_rate(null, 5, gen_random_uuid())$q$, '22023', 'invalid_vat_rate');
  perform public.stock_set_vat_rate(700, 5, gen_random_uuid());
  perform public.stock_set_vat_rate(0, 6, gen_random_uuid());
  perform public.stock_set_vat_rate(10000, 7, gen_random_uuid());
  perform public.stock_set_vat_rate(700, 8, gen_random_uuid());
  v_s := public.stock_opening_state();
  if (v_s#>>'{settings,vat_rate_bp}')::int <> 700 or (v_s#>>'{settings,version}')::bigint <> 9 then raise exception 'VAT back to 700 failed: %', v_s; end if;
end $$;

-- Confirm: gates, then success.
do $$ declare
  v_s jsonb; v_id uuid; v_ver bigint; v_r jsonb; v_n int; v_num text;
  v_p1 constant text := '98300000-0000-4000-a000-000000000001';
  v_p2 constant text := '98300000-0000-4000-a000-000000000002';
  v_req uuid := '98100000-0000-4000-a000-000000000004';
begin
  select (public.stock_opening_state()#>>'{draft,id}')::uuid, (public.stock_opening_state()#>>'{draft,version}')::bigint into v_id, v_ver;
  perform pg_temp.expect_error(format($q$select public.stock_confirm_opening(%L, %s, null, null, gen_random_uuid())$q$, v_id, v_ver), '22023', 'missing_cost');
  perform pg_temp.expect_error(format($q$select public.stock_confirm_opening(%L, %s, null, null, gen_random_uuid())$q$, v_id, v_ver + 1), 'PT409', 'stale_opening');
  perform pg_temp.expect_error(format($q$select public.stock_confirm_opening(gen_random_uuid(), 1, null, null, gen_random_uuid())$q$), '42501', 'opening_unavailable');
  v_r := public.stock_save_opening_draft(v_id, v_ver, jsonb_build_array(
    jsonb_build_object('product_id', v_p1, 'quantity', '5', 'pre_vat_cents', '10000', 'vat_cents', '700'),
    jsonb_build_object('product_id', v_p2, 'quantity', '2.5', 'pre_vat_cents', '3333', 'vat_cents', '233')), gen_random_uuid());
  v_ver := (v_r->>'version')::bigint;
  -- nothing is in force, so there is nothing to replace
  perform pg_temp.expect_error(format($q$select public.stock_confirm_opening(%L, %s, %L, 'x', gen_random_uuid())$q$, v_id, v_ver, gen_random_uuid()), '22023', 'invalid_replacement');

  v_n := pg_temp.q($q$select count(*) from private.sales_events where action = 'stock.opening.confirm'$q$)::int;
  v_r := public.stock_confirm_opening(v_id, v_ver, null, null, v_req);
  v_num := v_r->>'number';
  if (v_r->>'id')::uuid <> v_id or v_num !~ '^BKP-OB[0-9]{2}-[0-9]{4}$' then raise exception 'Confirm result wrong: %', v_r; end if;
  if public.stock_confirm_opening(v_id, v_ver, null, null, v_req) is distinct from v_r then raise exception 'Confirm replay must return the same result'; end if;
  if pg_temp.q($q$select count(*) from private.sales_events where action = 'stock.opening.confirm'$q$)::int <> v_n + 1 then raise exception 'Confirm replay wrote a second audit row'; end if;
  perform pg_temp.expect_error(format($q$select public.stock_confirm_opening(%L, %s, null, 'other', %L)$q$, v_id, v_ver, v_req), '22023', 'request_conflict');
  -- the same draft cannot be confirmed twice under a new request id
  perform pg_temp.expect_error(format($q$select public.stock_confirm_opening(%L, %s, null, null, gen_random_uuid())$q$, v_id, v_ver), '22023', 'opening_not_draft');
  perform pg_temp.expect_error(format($q$select public.stock_save_opening_draft(%L, %s, '[]'::jsonb, gen_random_uuid())$q$, v_id, v_ver + 1), '22023', 'opening_not_draft');

  v_s := public.stock_opening_state();
  if v_s->'draft' <> 'null'::jsonb or v_s#>>'{confirmed,number}' <> v_num or (v_s#>>'{confirmed,id}')::uuid <> v_id
    or v_s#>>'{confirmed,confirmed_by_name}' <> 'Stock opening Executive' or v_s#>>'{confirmed,pre_vat_total}' <> '13333'
    or v_s#>>'{confirmed,vat_total}' <> '933' or (v_s#>>'{confirmed,line_count}')::int <> 2
    or v_s#>>'{settings,opening_confirmed_at}' is null or v_s#>>'{settings,cutover_locked_at}' is null then
    raise exception 'Confirmed state wrong: %', v_s;
  end if;
  -- Lots equal the line totals, open = totals, fifo_at = cut-over 00:00 Bangkok
  if pg_temp.q($q$select count(*) from private.stock_lots$q$)::int <> 2 then raise exception 'One Lot per line expected'; end if;
  if pg_temp.q($q$select count(*) from private.stock_lots lo join private.stock_opening_lines l on l.id = lo.opening_line_id
    where lo.product_id = l.product_id and lo.source = 'opening' and lo.quantity = l.quantity and lo.pre_vat_cents = l.pre_vat_cents and lo.vat_cents = l.vat_cents
      and lo.open_qty = l.quantity and lo.open_pre_vat_cents = l.pre_vat_cents and lo.open_vat_cents = l.vat_cents
      and lo.fifo_at = timestamptz '2026-12-01 00:00:00+07'$q$)::int <> 2 then
    raise exception 'Lots must equal the lines, be fully open, and carry fifo_at = cut-over 00:00 Bangkok';
  end if;
  -- Only this count's row: the shared local DB may already hold confirm rows from real use, with other totals.
  if pg_temp.q($q$select count(*) from private.sales_events where action = 'stock.opening.confirm' and detail->>'number' is not null
    and detail->>'pre_vat_total' = '13333' and detail->>'vat_total' = '933' and (detail->>'line_count')::int = 2
    and detail->>'entity_id' = '$q$ || v_id || $q$'$q$)::int <> 1 then
    raise exception 'Confirm audit row must carry number, line count and totals';
  end if;
  perform set_config('so.first', v_id::text, true);
  perform set_config('so.locked', pg_temp.q($q$select cutover_locked_at::text from private.stock_settings$q$), true);
end $$;

-- After the first confirm: the cut-over is locked, a correction replaces in one step.
do $$ declare
  v_s jsonb; v_first uuid := current_setting('so.first')::uuid; v_id uuid; v_ver bigint; v_r jsonb; v_set int;
  v_p1 constant text := '98300000-0000-4000-a000-000000000001';
  v_p4 constant text := '98300000-0000-4000-a000-000000000004';
begin
  v_set := (public.stock_opening_state()#>>'{settings,version}')::int;
  perform pg_temp.expect_error(format($q$select public.stock_set_cutover('2026-12-05', %s, gen_random_uuid())$q$, v_set), '22023', 'cutover_locked');
  -- VAT is still changeable
  perform public.stock_set_vat_rate(700, v_set, gen_random_uuid());

  v_r := public.stock_save_opening_draft(null, null, jsonb_build_array(
    jsonb_build_object('product_id', v_p1, 'quantity', '4', 'pre_vat_cents', '8000', 'vat_cents', '560'),
    jsonb_build_object('product_id', v_p4, 'quantity', '1', 'pre_vat_cents', '500')), gen_random_uuid());
  v_id := (v_r->>'id')::uuid; v_ver := (v_r->>'version')::bigint;
  v_s := public.stock_opening_state();
  if v_s#>>'{draft,id}' <> v_id::text or v_s#>>'{confirmed,id}' <> v_first::text then raise exception 'Draft beside a confirmed count: %', v_s; end if;

  perform pg_temp.expect_error(format($q$select public.stock_confirm_opening(%L, %s, null, null, gen_random_uuid())$q$, v_id, v_ver), '22023', 'opening_exists');
  perform pg_temp.expect_error(format($q$select public.stock_confirm_opening(%L, %s, %L, 'wrong count', gen_random_uuid())$q$, v_id, v_ver, gen_random_uuid()), '22023', 'opening_exists');
  perform pg_temp.expect_error(format($q$select public.stock_confirm_opening(%L, %s, %L, null, gen_random_uuid())$q$, v_id, v_ver, v_first), '22023', 'invalid_reason');
  perform pg_temp.expect_error(format($q$select public.stock_confirm_opening(%L, %s, %L, '   ', gen_random_uuid())$q$, v_id, v_ver, v_first), '22023', 'invalid_reason');
  perform pg_temp.expect_error(format($q$select public.stock_confirm_opening(%L, %s, %L, %L, gen_random_uuid())$q$, v_id, v_ver, v_first, repeat('x', 501)), '22023', 'invalid_reason');
  if pg_temp.q($q$select count(*) from private.stock_openings where reversed_at is not null$q$)::int <> 0 then raise exception 'Refused confirms must reverse nothing'; end if;

  v_r := public.stock_confirm_opening(v_id, v_ver, v_first, '  นับผิด  ', gen_random_uuid());
  if (v_r->>'id')::uuid <> v_id or v_r->>'number' !~ '^BKP-OB[0-9]{2}-[0-9]{4}$' then raise exception 'Replacement result wrong: %', v_r; end if;
  -- old count reversed (fields set), its Lots closed, the new Lots open, locked_at unchanged
  if pg_temp.q(format($q$select count(*) from private.stock_openings where id = %L and state = 'confirmed' and reversed_at is not null
    and reversed_by = '98000000-0000-4000-a000-000000000002' and reversal_reason = 'นับผิด'$q$, v_first))::int <> 1 then raise exception 'Old count must be reversed with its reason'; end if;
  if pg_temp.q(format($q$select count(*) from private.stock_lots lo join private.stock_opening_lines l on l.id = lo.opening_line_id
    where l.opening_id = %L and lo.open_qty = 0 and lo.open_pre_vat_cents = 0 and lo.open_vat_cents = 0 and lo.quantity > 0 and lo.pre_vat_cents > 0$q$, v_first))::int <> 2 then
    raise exception 'Old Lots must have open = 0 and keep their totals';
  end if;
  if pg_temp.q(format($q$select count(*) from private.stock_lots lo join private.stock_opening_lines l on l.id = lo.opening_line_id
    where l.opening_id = %L and lo.open_qty = lo.quantity and lo.open_pre_vat_cents = lo.pre_vat_cents and lo.fifo_at = timestamptz '2026-12-01 00:00:00+07'$q$, v_id))::int <> 2 then
    raise exception 'New Lots must be fully open at the cut-over';
  end if;
  if pg_temp.q($q$select cutover_locked_at::text from private.stock_settings$q$) <> current_setting('so.locked') then raise exception 'cutover_locked_at must not change on a replacement'; end if;
  if pg_temp.q($q$select count(*) from private.stock_openings where state = 'confirmed' and reversed_at is null$q$)::int <> 1 then raise exception 'Only one unreversed confirmed count'; end if;
  if pg_temp.q(format($q$select count(*) from private.stock_openings where id = %L and replaces_opening_id = %L$q$, v_id, v_first))::int <> 1 then raise exception 'replaces_opening_id must be set'; end if;
  if pg_temp.q(format($q$select count(*) from private.sales_events where action = 'stock.opening.reverse' and detail->>'entity_id' = %L$q$, v_first))::int <> 1 then
    raise exception 'One reverse audit row expected'; end if;
  v_s := public.stock_opening_state();
  if v_s#>>'{confirmed,id}' <> v_id::text or v_s->'draft' <> 'null'::jsonb or v_s#>>'{settings,cutover_locked_at}' is null then raise exception 'State after replacement: %', v_s; end if;
  perform set_config('so.second', v_id::text, true);
end $$;

-- An empty count confirms with no Lots, replacing the second one.
do $$ declare v_r jsonb; v_id uuid; v_second uuid := current_setting('so.second')::uuid; v_lots int;
begin
  v_r := public.stock_save_opening_draft(null, null, '[]'::jsonb, gen_random_uuid());
  v_id := (v_r->>'id')::uuid;
  v_lots := pg_temp.q($q$select count(*) from private.stock_lots$q$)::int;
  v_r := public.stock_confirm_opening(v_id, (v_r->>'version')::bigint, v_second, 'empty warehouse', gen_random_uuid());
  if v_r->>'number' is null then raise exception 'Empty count must confirm: %', v_r; end if;
  if pg_temp.q($q$select count(*) from private.stock_lots$q$)::int <> v_lots then raise exception 'An empty count creates no Lots'; end if;
  if pg_temp.q($q$select count(*) from private.stock_lots where open_qty > 0$q$)::int <> 0 then raise exception 'The replaced count must leave nothing open'; end if;
  if pg_temp.q($q$select count(*) from private.stock_openings where state = 'confirmed' and reversed_at is null$q$)::int <> 1 then raise exception 'Only one unreversed confirmed count'; end if;
  if (public.stock_opening_state()#>>'{confirmed,line_count}')::int <> 0 then raise exception 'Empty count must read back with no lines'; end if;
  if pg_temp.q($q$select count(distinct number) from private.stock_openings where number is not null$q$)::int <> 3 then raise exception 'Three distinct numbers expected'; end if;
end $$;
reset role;

select 'PASS: Stock opening: anon and public refused, Sale/Staff/inactive Executive refused, cut-over and VAT (replay, conflict, stale, locked), draft validation, confirm gates (cutover_required, missing_cost, opening_exists, invalid_reason, invalid_replacement), Lots and fifo_at, one-step replacement, empty count' as result;
rollback;

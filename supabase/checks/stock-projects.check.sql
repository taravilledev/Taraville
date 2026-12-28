-- Disposable local PostgreSQL ONLY, after all migrations (supabase db reset on the local stack).
-- No remote execution. Fixtures and mutations roll back.
-- BKP Stock MVP B3: Projects without a Lead, plots, options, Stock-origin cancel, and the Lead-origin paths staying clean.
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
-- Everything the sales and Lead screens read, as the current user; compared before and after a Stock-origin Project exists.
create function pg_temp.snap() returns jsonb language plpgsql as $$
declare v_month date := date_trunc('month', now() at time zone 'Asia/Bangkok')::date; v_role text := (public.sales_bootstrap()->'actor'->>'role');
begin
  return jsonb_build_object('projects', (select count(*) from public.projects),
    'report', public.walkin_monthly_report(v_month, null, null), 'cases', public.sales_case_list(null, null, null),
    'queue', public.sales_work_queue(),
    'summary', case when v_role = 'executive' then public.sales_executive_summary(v_month, (now() at time zone 'Asia/Bangkok')::date) end,
    'work', case when v_role = 'executive' then public.sales_executive_work(null, 'all', null) end,
    'overview', case when v_role = 'executive' then public.sales_dashboard_overview(null) end);
end $$;

insert into auth.users(id) values
 ('95000000-0000-4000-a000-000000000001'), ('95000000-0000-4000-a000-000000000002'), ('95000000-0000-4000-a000-000000000003'),
 ('95000000-0000-4000-a000-000000000004'), ('95000000-0000-4000-a000-000000000005');
insert into public.staff(id, full_name, role, is_active) values
 ('95000000-0000-4000-a000-000000000001', 'Stock projects Sale', 'sale', true),
 ('95000000-0000-4000-a000-000000000002', 'Stock projects Executive', 'executive', true),
 ('95000000-0000-4000-a000-000000000003', 'Stock projects Staff (no grant)', 'sale', true),
 ('95000000-0000-4000-a000-000000000004', 'Stock projects Staff inactive', 'sale', false),
 ('95000000-0000-4000-a000-000000000005', 'Stock projects Staff granted', 'sale', true)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
-- ADR 0080: Staff (stored 'sale') holds every default grant. These fixtures model people with no grants: switch every action off,
-- then each case below enables only what it tests.
insert into private.sales_capabilities(staff_id, action, enabled, scope, changed_by)
select s.id, a, false, 'all', s.id from public.staff s cross join unnest(array['case.view','case.create','case.edit','financial.view','financial.prepare','financial.confirm','receipt.issue','receipt.cancel','refund.request','refund.approve','refund.pay','contract.sign','contract.amend','contract.cancel','billing.issue','acceptance.record','catalog.manage','stock.view','stock.cost_view','stock.receive','stock.issue','stock.product.maintain','stock.supplier.maintain','stock.project.maintain','website.manage']) a
where s.role = 'sale' and s.id::text like '95000000-%'
on conflict (staff_id, action) do update set enabled = false, scope = 'all';


-- Table shape: the origin rule, the stock site-name rule, and no API access to plots.
do $$ declare v_exec uuid := '95000000-0000-4000-a000-000000000002';
begin
  perform pg_temp.expect_error(format($q$insert into public.projects(code, brand, origin, created_by, create_request_id) values ('X-1', 'BAAN_KUNAPAP', 'stock', %L, gen_random_uuid())$q$, v_exec), '23514');
  perform pg_temp.expect_error(format($q$insert into public.projects(code, brand, origin, site_name, created_by, create_request_id) values ('X-2', 'BAAN_KUNAPAP', 'lead', 'x', %L, gen_random_uuid())$q$, v_exec), '23514');
  perform pg_temp.expect_error(format($q$insert into public.projects(code, brand, origin, site_name, created_by, create_request_id) values ('X-3', 'BAAN_KUNAPAP', 'stock', '   ', %L, gen_random_uuid())$q$, v_exec), '23514');
end $$;

-- A Lead-origin Project owned by the Sale: the regression subject.
-- Opening it needs the case.create right (20270114100000), the only one this Sale has.
update private.sales_capabilities set enabled = true where staff_id = '95000000-0000-4000-a000-000000000001' and action = 'case.create';
set local role authenticated;
select pg_temp.as_user('95000000-0000-4000-a000-000000000001');
do $$ declare v_lead public.leads; v_project public.projects;
begin
  select * into v_lead from public.walkin_create_lead_with_privacy(gen_random_uuid(), 'BAAN_KUNAPAP',
    '{"first_name":"Stockproj fixture","phone":"0000000000"}', '{}',
    '95000000-0000-4000-a000-000000000001', 'walkin-live-2026-10-30.1', true, true, false);
  select * into v_project from public.walkin_open_project(v_lead.id, v_lead.version, gen_random_uuid());
  if v_project.origin <> 'lead' or v_project.site_name is not null then raise exception 'Lead-origin open must default to origin lead'; end if;
  perform set_config('sp.lead', v_lead.id::text, true);
  perform set_config('sp.lead_project', v_project.id::text, true);
  perform set_config('sp.lead_code', v_project.code, true);
  perform set_config('sp.snap_sale', pg_temp.snap()::text, true);
end $$;
select pg_temp.as_user('95000000-0000-4000-a000-000000000002');
do $$ begin perform set_config('sp.snap_exec', pg_temp.snap()::text, true); end $$;
reset role;
do $$ begin
  perform set_config('sp.stages', (select jsonb_agg(private.walkin_lead_stage(l) order by l.id)::text from public.leads l), true);
end $$;

-- Denial: Sale, Staff without a grant, inactive Staff, anon.
set local role authenticated;
select pg_temp.as_user('95000000-0000-4000-a000-000000000001');
do $$ declare v_sql text; v_project text := current_setting('sp.lead_project');
begin
  foreach v_sql in array array[
    $q$select public.stock_register_project('Site', null, gen_random_uuid())$q$,
    format($q$select public.stock_update_project(%L, 1, 'Site', null, gen_random_uuid())$q$, v_project),
    format($q$select public.stock_save_plot(%L, null, 'A1', true, gen_random_uuid())$q$, v_project),
    $q$select public.stock_project_options(null, false)$q$
  ] loop
    perform pg_temp.expect_error(v_sql, '42501', 'sales_permission_denied');
  end loop;
end $$;
select pg_temp.as_user('95000000-0000-4000-a000-000000000003');
do $$ declare v_sql text; v_project text := current_setting('sp.lead_project');
begin
  foreach v_sql in array array[
    $q$select public.stock_register_project('Site', null, gen_random_uuid())$q$,
    format($q$select public.stock_update_project(%L, 1, 'Site', null, gen_random_uuid())$q$, v_project),
    format($q$select public.stock_save_plot(%L, null, 'A1', true, gen_random_uuid())$q$, v_project),
    $q$select public.stock_project_options(null, false)$q$
  ] loop
    perform pg_temp.expect_error(v_sql, '42501', 'sales_permission_denied');
  end loop;
end $$;
select pg_temp.as_user('95000000-0000-4000-a000-000000000004');
do $$ begin
  perform pg_temp.expect_error($q$select public.stock_register_project('Site', null, gen_random_uuid())$q$, '42501', 'active_staff_required');
  perform pg_temp.expect_error($q$select public.stock_project_options(null, false)$q$, '42501', 'active_staff_required');
end $$;
reset role;
do $$ declare v_sig text;
begin
  foreach v_sig in array array['public.stock_register_project(text,text,uuid)', 'private.stock_register_project(text,text,uuid)',
    'public.stock_update_project(uuid,bigint,text,text,uuid)', 'private.stock_update_project(uuid,bigint,text,text,uuid)',
    'public.stock_save_plot(uuid,uuid,text,boolean,uuid)', 'private.stock_save_plot(uuid,uuid,text,boolean,uuid)',
    'public.stock_project_options(text,boolean)', 'private.stock_project_options(text,boolean)'] loop
    if has_function_privilege('anon', v_sig, 'EXECUTE') or has_function_privilege('public', v_sig, 'EXECUTE') then
      raise exception '% must not be executable by anon or public', v_sig;
    end if;
    if not has_function_privilege('authenticated', v_sig, 'EXECUTE') then raise exception '% must be executable by authenticated', v_sig; end if;
  end loop;
  if has_table_privilege('authenticated', 'private.stock_project_plots', 'SELECT') or has_table_privilege('anon', 'private.stock_project_plots', 'SELECT')
    or has_table_privilege('authenticated', 'public.projects', 'INSERT') or has_table_privilege('authenticated', 'public.projects', 'UPDATE') then
    raise exception 'API roles must not touch plots or write projects directly';
  end if;
end $$;
set local role anon;
do $$ begin
  perform pg_temp.expect_error($q$select public.stock_register_project('Site', null, gen_random_uuid())$q$, '42501');
  perform pg_temp.expect_error($q$select public.stock_project_options(null, false)$q$, '42501');
end $$;
reset role;

-- Executive happy paths.
set local role authenticated;
select pg_temp.as_user('95000000-0000-4000-a000-000000000002');
do $$ declare v_req uuid := '95100000-0000-4000-a000-000000000001'; v_r jsonb; v_r2 jsonb;
  v_lead_no int := right(current_setting('sp.lead_code'), 3)::int;
begin
  v_r := public.stock_register_project('  Plot site 7  ', 'Ban Pong', v_req);
  -- projects RLS hides the row from the Executive, so the id and code come from the RPC result; the row is read as postgres below
  perform set_config('sp.stock', v_r->>'id', true);
  perform set_config('sp.stock_code', v_r->>'code', true);
  v_r2 := public.stock_register_project('  Plot site 7  ', 'Ban Pong', v_req);
  if v_r2 is distinct from v_r then raise exception 'Replay must return the same result: % vs %', v_r, v_r2; end if;
  if jsonb_array_length(public.stock_project_options('Plot site 7', false)) <> 1 then raise exception 'Replay created a second Project'; end if;
  if (v_r->>'code') <> 'BKP-' || right(to_char((extract(year from now() at time zone 'Asia/Bangkok')::int + 543) % 100, 'FM00'), 2) || '-' || lpad((v_lead_no + 1)::text, 3, '0') then
    raise exception 'Stock-origin code must continue the one BKP series, got % after Lead code %', v_r->>'code', current_setting('sp.lead_code');
  end if;
  perform pg_temp.expect_error(format($q$select public.stock_register_project('Other site', null, %L)$q$, v_req), '22023', 'request_conflict');
  perform pg_temp.expect_error($q$select public.stock_register_project('   ', null, gen_random_uuid())$q$, '22023', 'invalid_site_name');
  perform pg_temp.expect_error($q$select public.stock_register_project(null, null, gen_random_uuid())$q$, '22023', 'invalid_site_name');
  perform pg_temp.expect_error(format($q$select public.stock_register_project(%L, null, gen_random_uuid())$q$, repeat('x', 201)), '22023', 'invalid_site_name');
  perform pg_temp.expect_error(format($q$select public.stock_register_project('Site', %L, gen_random_uuid())$q$, repeat('x', 501)), '22023', 'invalid_location');
  perform pg_temp.expect_error($q$select public.stock_register_project('Site', null, null)$q$, '22023', 'request_id_required');
end $$;
reset role;
do $$ declare v_p public.projects := (select p from public.projects p where id = current_setting('sp.stock')::uuid);
begin
  if v_p.origin <> 'stock' or v_p.lead_id is not null or v_p.brand <> 'BAAN_KUNAPAP' or v_p.site_name <> 'Plot site 7' or v_p.location <> 'Ban Pong'
    or v_p.status <> 'active' or v_p.version <> 1 or v_p.created_by <> '95000000-0000-4000-a000-000000000002'
    or v_p.create_request_id <> '95100000-0000-4000-a000-000000000001' then
    raise exception 'Registered Stock-origin row is wrong: %', to_jsonb(v_p);
  end if;
  if (select count(*) from private.sales_events where action = 'stock.project.register' and detail->>'entity_id' = v_p.id::text and case_id is null) <> 1 then
    raise exception 'Register must write exactly one audit event with case_id null';
  end if;
end $$;

-- walkin_open_project replay: a request id that created a Stock-origin Project conflicts instead of returning it.
set local role authenticated;
select pg_temp.as_user('95000000-0000-4000-a000-000000000002');
do $$ begin
  perform pg_temp.expect_error(format($q$select public.walkin_open_project(%L, (select version from public.leads where id = %L), '95100000-0000-4000-a000-000000000001')$q$,
    current_setting('sp.lead'), current_setting('sp.lead')), '22023', 'request_conflict');
  end $$;
reset role;

-- Update: version, replay, validation, Lead-origin site name, Stock-origin may not blank it.
set local role authenticated;
select pg_temp.as_user('95000000-0000-4000-a000-000000000002');
do $$ declare v_stock uuid := current_setting('sp.stock')::uuid; v_lp uuid := current_setting('sp.lead_project')::uuid;
  v_req uuid := '95100000-0000-4000-a000-000000000002'; v_r jsonb; v_o jsonb;
begin
  perform pg_temp.expect_error(format($q$select public.stock_update_project(%L, 5, 'Renamed', null, gen_random_uuid())$q$, v_stock), 'PT409', 'stale_project');
  v_r := public.stock_update_project(v_stock, 1, 'Plot site 7B', 'Ban Pong 2', v_req);
  if (v_r->>'version')::int <> 2 then raise exception 'Update must bump the version: %', v_r; end if;
  if public.stock_update_project(v_stock, 1, 'Plot site 7B', 'Ban Pong 2', v_req) is distinct from v_r then raise exception 'Update replay must return the same result'; end if;
  perform pg_temp.expect_error(format($q$select public.stock_update_project(%L, 1, 'Different', null, %L)$q$, v_stock, v_req), '22023', 'request_conflict');
  perform pg_temp.expect_error(format($q$select public.stock_update_project(%L, 2, '  ', null, gen_random_uuid())$q$, v_stock), '22023', 'invalid_site_name');
  perform pg_temp.expect_error(format($q$select public.stock_update_project(%L, 2, 'x', %L, gen_random_uuid())$q$, v_stock, repeat('x', 501)), '22023', 'invalid_location');
  perform pg_temp.expect_error($q$select public.stock_update_project(gen_random_uuid(), 1, 'x', null, gen_random_uuid())$q$, '42501', 'project_unavailable');
  -- any Project: set a Stock name on the Lead-origin Project, clear it again
  v_r := public.stock_update_project(v_lp, (select (o->>'version')::bigint from jsonb_array_elements(public.stock_project_options(null, false)) o where (o->>'id')::uuid = v_lp),
    'Show house', 'Soi 5', gen_random_uuid());
  v_o := (select o from jsonb_array_elements(public.stock_project_options(null, false)) o where (o->>'id')::uuid = v_lp);
  if v_o->>'site_name' <> 'Show house' or v_o->>'origin' <> 'lead' then raise exception 'Lead-origin site name not shown: %', v_o; end if;
  perform public.stock_update_project(v_lp, (v_r->>'version')::bigint, '', null, gen_random_uuid());
  if (select o->>'site_name' from jsonb_array_elements(public.stock_project_options(null, false)) o where (o->>'id')::uuid = v_lp) is not null then
    raise exception 'A Lead-origin Project may clear its site name';
  end if;
end $$;
reset role;

-- Plots.
set local role authenticated;
select pg_temp.as_user('95000000-0000-4000-a000-000000000002');
do $$ declare v_stock uuid := current_setting('sp.stock')::uuid; v_lp uuid := current_setting('sp.lead_project')::uuid;
  v_req uuid := '95100000-0000-4000-a000-000000000003'; v_r jsonb; v_plot uuid; v_other uuid; v_o jsonb;
begin
  v_r := public.stock_save_plot(v_stock, null, '  Plot A1  ', true, v_req);
  v_plot := (v_r->>'id')::uuid;
  if public.stock_save_plot(v_stock, null, '  Plot A1  ', true, v_req) is distinct from v_r then raise exception 'Plot replay must return the same result'; end if;
  perform pg_temp.expect_error(format($q$select public.stock_save_plot(%L, null, 'Plot A1 renamed', true, %L)$q$, v_stock, v_req), '22023', 'request_conflict');
  perform pg_temp.expect_error(format($q$select public.stock_save_plot(%L, null, ' plot a1', true, gen_random_uuid())$q$, v_stock), '23505', 'duplicate_plot_name');
  perform pg_temp.expect_error(format($q$select public.stock_save_plot(%L, null, 'PLOT A1 ', false, gen_random_uuid())$q$, v_stock), '23505', 'duplicate_plot_name');
  perform pg_temp.expect_error(format($q$select public.stock_save_plot(%L, null, '   ', true, gen_random_uuid())$q$, v_stock), '22023', 'invalid_plot');
  perform pg_temp.expect_error(format($q$select public.stock_save_plot(%L, null, %L, true, gen_random_uuid())$q$, v_stock, repeat('x', 101)), '22023', 'invalid_plot');
  perform pg_temp.expect_error(format($q$select public.stock_save_plot(%L, null, 'A9', null, gen_random_uuid())$q$, v_stock), '22023', 'invalid_plot');
  perform pg_temp.expect_error($q$select public.stock_save_plot(gen_random_uuid(), null, 'A9', true, gen_random_uuid())$q$, '42501', 'project_unavailable');
  -- the same name in another Project is fine; a plot id of another Project is refused
  v_other := ((public.stock_save_plot(v_lp, null, 'Plot A1', true, gen_random_uuid()))->>'id')::uuid;
  perform pg_temp.expect_error(format($q$select public.stock_save_plot(%L, %L, 'Moved', true, gen_random_uuid())$q$, v_stock, v_other), '42501', 'plot_unavailable');
  perform pg_temp.expect_error(format($q$select public.stock_save_plot(%L, %L, 'Moved', true, gen_random_uuid())$q$, v_lp, v_plot), '42501', 'plot_unavailable');
  -- a second plot, rename, rename onto an existing name, deactivate
  v_other := ((public.stock_save_plot(v_stock, null, 'Plot B2', true, gen_random_uuid()))->>'id')::uuid;
  perform pg_temp.expect_error(format($q$select public.stock_save_plot(%L, %L, 'plot a1', true, gen_random_uuid())$q$, v_stock, v_other), '23505', 'duplicate_plot_name');
  perform public.stock_save_plot(v_stock, v_other, 'Plot B3', true, gen_random_uuid());
  perform public.stock_save_plot(v_stock, v_plot, 'Plot A1', false, gen_random_uuid());
  v_o := (select o from jsonb_array_elements(public.stock_project_options(null, false)) o where (o->>'id')::uuid = v_stock);
  -- every plot comes back with its flag, active first, so the Project page can reactivate
  if jsonb_array_length(v_o->'plots') <> 2 or v_o->'plots'->0->>'name' <> 'Plot B3' or (v_o->'plots'->0->>'is_active')::boolean is not true
    or v_o->'plots'->1->>'name' <> 'Plot A1' or (v_o->'plots'->1->>'is_active')::boolean is not false then
    raise exception 'Options must list every plot with is_active, active first: %', v_o;
  end if;
  -- reactivate, then deactivate again so later assertions see the same state
  perform public.stock_save_plot(v_stock, v_plot, 'Plot A1', true, gen_random_uuid());
  v_o := (select o from jsonb_array_elements(public.stock_project_options(null, false)) o where (o->>'id')::uuid = v_stock);
  if not exists (select 1 from jsonb_array_elements(v_o->'plots') pl where pl->>'name' = 'Plot A1' and (pl->>'is_active')::boolean) then
    raise exception 'A deactivated plot must reactivate: %', v_o;
  end if;
  perform public.stock_save_plot(v_stock, v_plot, 'Plot A1', false, gen_random_uuid());
  -- a deactivated plot still holds its name
  perform pg_temp.expect_error(format($q$select public.stock_save_plot(%L, null, 'plot a1', true, gen_random_uuid())$q$, v_stock), '23505', 'duplicate_plot_name');
end $$;
reset role;
do $$ begin
  if (select count(*) from private.stock_project_plots where project_id = current_setting('sp.stock')::uuid) <> 2 then raise exception 'Plots are deactivated, never deleted'; end if;
  if (select count(*) from private.sales_events where action = 'stock.plot.save' and detail->>'entity' = 'plot') < 5 then raise exception 'Plot saves must be audited'; end if;
  if (select count(*) from private.sales_events where action = 'stock.project.update' and detail->>'entity_id' = current_setting('sp.stock')) <> 1 then raise exception 'Update must be audited once'; end if;
end $$;

-- Options: operational identity only, never Lead or customer fields.
set local role authenticated;
select pg_temp.as_user('95000000-0000-4000-a000-000000000002');
do $$ declare v_o jsonb := public.stock_project_options(null, false);
begin
  -- the DB may hold Projects from earlier runs: count only the fixtures, and prove the rule (active only) on every returned row
  if (select count(*) from jsonb_array_elements(v_o) e where e->>'id' in (current_setting('sp.stock'), current_setting('sp.lead_project'))) <> 2 then
    raise exception 'Options should list the two active fixture Projects: %', v_o;
  end if;
  if exists (select 1 from jsonb_array_elements(v_o) e where e->>'status' <> 'active') then raise exception 'Options must list only active Projects: %', v_o; end if;
  if exists (select 1 from jsonb_array_elements(v_o) e, jsonb_object_keys(e) k
      where k not in ('id', 'code', 'site_name', 'location', 'status', 'origin', 'version', 'plots', 'cost_kind', 'cost_company'))
    or exists (select 1 from jsonb_array_elements(v_o) e, jsonb_array_elements(e->'plots') pl, jsonb_object_keys(pl) k where k not in ('id', 'name', 'is_active')) then
    raise exception 'Options expose a field outside the allowed set: %', v_o;
  end if;
  -- Drop the UUIDs first: the zeros in a fixture id look like the fixture phone.
  if regexp_replace(v_o::text, '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}', '', 'g') ~ 'Stockproj|lead_id|0000000000' then raise exception 'Options leak Lead data: %', v_o; end if;
  if jsonb_array_length(public.stock_project_options('plot site', false)) <> 1 or jsonb_array_length(public.stock_project_options(upper(current_setting('sp.lead_code')), false)) <> 1
    or jsonb_array_length(public.stock_project_options('no-such-site', false)) <> 0 or jsonb_array_length(public.stock_project_options('%', false)) <> 0 then
    raise exception 'Search must match code or site name, case-insensitively, and treat %% literally';
  end if;
end $$;
reset role;

-- Stock-origin cancel: Executive only, no Lead involved; hidden from options unless an Executive asks.
set local role authenticated;
select pg_temp.as_user('95000000-0000-4000-a000-000000000001');
do $$ begin
  perform pg_temp.expect_error(format($q$select public.walkin_cancel_project(%L, 2, gen_random_uuid(), 'No')$q$, current_setting('sp.stock')), '42501', 'access_denied');
end $$;
select pg_temp.as_user('95000000-0000-4000-a000-000000000003');
do $$ begin
  perform pg_temp.expect_error(format($q$select public.walkin_cancel_project(%L, 2, gen_random_uuid(), 'No')$q$, current_setting('sp.stock')), '42501', 'access_denied');
end $$;
select pg_temp.as_user('95000000-0000-4000-a000-000000000002');
do $$ declare v_stock text := current_setting('sp.stock'); v_req uuid := '95100000-0000-4000-a000-000000000004'; v_p public.projects; v_p2 public.projects;
begin
  perform pg_temp.expect_error(format($q$select public.walkin_cancel_project(%L, 2, gen_random_uuid(), '  ')$q$, v_stock), '22023', 'invalid_cancel_reason');
  perform pg_temp.expect_error(format($q$select public.walkin_cancel_project(%L, 9, gen_random_uuid(), 'Dup')$q$, v_stock), 'PT409', 'stale_project');
  perform pg_temp.expect_error($q$select public.walkin_cancel_project(gen_random_uuid(), 1, gen_random_uuid(), 'Dup')$q$, '42501', 'access_denied');
  select * into v_p from public.walkin_cancel_project(v_stock::uuid, 2, v_req, 'Stock test cancel');
  if v_p.status <> 'cancelled' or v_p.version <> 3 or v_p.lead_id is not null or v_p.cancelled_by <> '95000000-0000-4000-a000-000000000002' then
    raise exception 'Stock-origin cancel result is wrong: %', to_jsonb(v_p);
  end if;
  select * into v_p2 from public.walkin_cancel_project(v_stock::uuid, 2, v_req, 'Stock test cancel');
  if v_p2 is distinct from v_p then raise exception 'Cancel replay must return the same row'; end if;
  perform pg_temp.expect_error(format($q$select public.walkin_cancel_project(%L, 2, %L, 'Other reason')$q$, v_stock, v_req), '22023', 'request_conflict');
  perform pg_temp.expect_error(format($q$select public.walkin_cancel_project(%L, 3, gen_random_uuid(), 'Again')$q$, v_stock), '22023', 'invalid_project_state');
  -- a cancelled Project is read-only
  perform pg_temp.expect_error(format($q$select public.stock_update_project(%L, 3, 'Renamed', null, gen_random_uuid())$q$, v_stock), '22023', 'project_cancelled');
  perform pg_temp.expect_error(format($q$select public.stock_save_plot(%L, null, 'Late plot', true, gen_random_uuid())$q$, v_stock), '22023', 'project_cancelled');
  if (select count(*) from jsonb_array_elements(public.stock_project_options(null, false)) o where o->>'id' in (v_stock, current_setting('sp.lead_project'))) <> 1
    or exists (select 1 from jsonb_array_elements(public.stock_project_options(null, false)) o where o->>'id' = v_stock or o->>'status' <> 'active') then
    raise exception 'A cancelled Project must be hidden from options by default';
  end if;
  if not exists (select 1 from jsonb_array_elements(public.stock_project_options(null, true)) o where o->>'id' = v_stock and o->>'status' = 'cancelled') then
    raise exception 'An Executive can include cancelled Projects';
  end if;
end $$;
reset role;

-- A granted Staff user, using real capability rows (B2 widened the CHECK).
insert into private.sales_capabilities(staff_id, action, enabled, scope, changed_by) values
  ('95000000-0000-4000-a000-000000000005', 'stock.view', true, 'all', '95000000-0000-4000-a000-000000000002'),
  ('95000000-0000-4000-a000-000000000005', 'stock.project.maintain', true, 'all', '95000000-0000-4000-a000-000000000002'),
  ('95000000-0000-4000-a000-000000000003', 'stock.view', true, 'all', '95000000-0000-4000-a000-000000000002')
on conflict (staff_id, action) do update set enabled = excluded.enabled, scope = excluded.scope, changed_by = excluded.changed_by;
set local role authenticated;
select pg_temp.as_user('95000000-0000-4000-a000-000000000005');
do $$ declare v_r jsonb; v_id uuid;
begin
  v_r := public.stock_register_project('Granted site', null, gen_random_uuid());
  v_id := (v_r->>'id')::uuid;
  perform public.stock_update_project(v_id, 1, 'Granted site 2', 'Loc', gen_random_uuid());
  perform public.stock_save_plot(v_id, null, 'G1', true, gen_random_uuid());
  if jsonb_array_length(public.stock_project_options('granted', false)) <> 1 then raise exception 'Granted Staff must see the Project they registered'; end if;
  perform pg_temp.expect_error($q$select public.stock_project_options(null, true)$q$, '42501', 'executive_required');
  perform pg_temp.expect_error(format($q$select public.walkin_cancel_project(%L, 2, gen_random_uuid(), 'No')$q$, v_id), '42501', 'access_denied');
  -- ADR 0080: Staff (stored 'sale') reads every Lead and Project like a Sale user, so there is no "cannot read public.projects" assertion any more.
  perform pg_temp.expect_error($q$select count(*) from private.stock_project_plots$q$, '42501');
end $$;
-- view-only grant: options yes, writes no
select pg_temp.as_user('95000000-0000-4000-a000-000000000003');
do $$ begin
  perform public.stock_project_options(null, false);
  perform pg_temp.expect_error($q$select public.stock_register_project('Site', null, gen_random_uuid())$q$, '42501', 'sales_permission_denied');
end $$;
reset role;

-- Sales numbers stay clean: nothing the Lead, sales or report screens read changed because Stock-origin Projects exist.
set local role authenticated;
select pg_temp.as_user('95000000-0000-4000-a000-000000000001');
do $$ declare v_before jsonb := current_setting('sp.snap_sale')::jsonb; v_after jsonb := pg_temp.snap();
begin
  if v_before is distinct from v_after then
    raise exception 'Sale-visible numbers changed: before % after %', v_before, v_after;
  end if;
  if exists(select 1 from public.projects where origin = 'stock') or (select count(*) from public.projects where id in (current_setting('sp.stock')::uuid, current_setting('sp.lead_project')::uuid)) <> 1 then
    raise exception 'A Sale must read no Stock-origin Project through projects RLS';
  end if;
end $$;
select pg_temp.as_user('95000000-0000-4000-a000-000000000002');
do $$ declare v_before jsonb := current_setting('sp.snap_exec')::jsonb; v_after jsonb := pg_temp.snap();
begin
  if v_before is distinct from v_after then
    raise exception 'Executive-visible numbers changed: before % after %', v_before, v_after;
  end if;
  if exists(select 1 from public.projects where origin = 'stock') then raise exception 'An Executive must read no Stock-origin Project through projects RLS'; end if;
  if v_after::text like '%' || current_setting('sp.stock_code') || '%' then raise exception 'A report mentions the Stock-origin code'; end if;
end $$;
reset role;
do $$ begin
  if (select jsonb_agg(private.walkin_lead_stage(l) order by l.id)::text from public.leads l) is distinct from current_setting('sp.stages') then
    raise exception 'walkin_lead_stage changed after Stock-origin Projects were registered';
  end if;
  if (select count(*) from public.projects where origin = 'stock' and created_by in ('95000000-0000-4000-a000-000000000002', '95000000-0000-4000-a000-000000000005')) <> 2 then raise exception 'Expected two Stock-origin Projects in the fixture'; end if;
end $$;

-- Lead-origin cancel is unchanged: it locks the Lead and bumps its version.
set local role authenticated;
select pg_temp.as_user('95000000-0000-4000-a000-000000000002');
do $$ declare v_lead uuid := current_setting('sp.lead')::uuid; v_lp uuid := current_setting('sp.lead_project')::uuid;
  v_lead_v bigint := (select version from public.leads where id = v_lead); v_p public.projects;
begin
  select * into v_p from public.walkin_cancel_project(v_lp, (select version from public.projects where id = v_lp), gen_random_uuid(), 'Lead-origin cancel');
  if v_p.status <> 'cancelled' or v_p.origin <> 'lead' or v_p.lead_id <> v_lead then raise exception 'Lead-origin cancel result changed: %', to_jsonb(v_p); end if;
  if (select version from public.leads where id = v_lead) <> v_lead_v + 1 then raise exception 'Lead-origin cancel must still bump the Lead version'; end if;
end $$;
reset role;

-- Audit: the Stock-origin cancel (and its replay) wrote exactly one stock.project.cancel; the Lead-origin cancel wrote none.
do $$
begin
  if (select count(*) from private.sales_events where action = 'stock.project.cancel' and detail->>'entity_id' = current_setting('sp.stock')) <> 1
    or exists (select 1 from private.sales_events where action = 'stock.project.cancel' and detail->>'entity_id' = current_setting('sp.lead_project'))
    or not exists (select 1 from private.sales_events where action = 'stock.project.cancel'
      and detail->>'entity_id' = current_setting('sp.stock') and detail->>'reason' = 'Stock test cancel') then
    raise exception 'Stock-origin cancel must be audited once, Lead-origin cancel not at all';
  end if;
end $$;

-- The other direction: a request id that opened a Lead Project cannot register a Stock one.
set local role authenticated;
select pg_temp.as_user('95000000-0000-4000-a000-000000000002');
do $$ declare v_req uuid := '95100000-0000-4000-a000-000000000005'; v_lead uuid := current_setting('sp.lead')::uuid;
begin
  perform public.walkin_open_project(v_lead, (select version from public.leads where id = v_lead), v_req);
  perform pg_temp.expect_error(format($q$select public.stock_register_project('Site', null, %L)$q$, v_req), '22023', 'request_conflict');
end $$;
reset role;

select 'PASS: Stock-origin Projects register, update, take plots and cancel through the RPCs; options expose no Lead data; sale/staff/anon are denied; replay, conflict and stale checks hold; no sales, report or Lead screen changes' as result;
rollback;

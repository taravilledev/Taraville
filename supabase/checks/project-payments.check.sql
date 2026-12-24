-- Disposable local PostgreSQL ONLY, after all migrations. No remote execution. Fixtures and mutations roll back.
-- ADR 0094: sub-types, Project company/type, project payments, the summary reads, evidence-file RPC gates, bills before the opening count.
-- This session does not load safeupdate: scripts/project-payments.check.mts covers the write RPCs over HTTP.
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
create function pg_temp.as_user(p_id text) returns void language sql as $$ select set_config('request.jwt.claim.sub', p_id, true) $$;
create function pg_temp.ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin if p_cond is not true then raise exception 'FAILED: %', p_msg; end if; end $$;
create function pg_temp.q(p_sql text) returns text language plpgsql security definer as $$
declare v_out text;
begin execute p_sql into v_out; return v_out; end $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Bangkok')::date $$;
-- Fixed ids. 1 Executive, 2 Staff with every Stock grant, 3 receive+view without cost_view, 4 cost_view+view without receive.
create function pg_temp.u(p_n int) returns text language sql as $$ select '98000000-0000-4000-a000-00000000000' || p_n $$;
create function pg_temp.p(p_n int) returns uuid language sql as $$ select ('98600000-0000-4000-a000-00000000000' || p_n)::uuid $$;
create function pg_temp.cat(p_code text) returns uuid language sql security definer as $$
  select id from private.stock_expense_categories where account_code = p_code $$;
create function pg_temp.pay(p_project uuid, p_code text, p_payee text, p_net text, p_withheld text default '0', p_claimed date default null,
  p_ack boolean default false, p_request uuid default null, p_plot uuid default null, p_paid date default null) returns uuid language sql as $$
  select (public.stock_record_project_payment(p_project, p_plot, pg_temp.cat(p_code), p_payee, null, coalesce(p_claimed, pg_temp.today()),
    p_paid, p_net, p_withheld, null, p_ack, coalesce(p_request, gen_random_uuid()))->>'id')::uuid $$;

insert into auth.users(id) select pg_temp.u(n)::uuid from generate_series(1, 4) n;
insert into public.staff(id, full_name, role, is_active) values
 (pg_temp.u(1)::uuid, 'Pay Executive', 'executive', true), (pg_temp.u(2)::uuid, 'Pay Full', 'sale', true),
 (pg_temp.u(3)::uuid, 'Pay No cost view', 'sale', true), (pg_temp.u(4)::uuid, 'Pay No receive', 'sale', true)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
insert into private.sales_capabilities(staff_id, action, enabled, scope, changed_by)
select s.id, a, case when s.id = pg_temp.u(2)::uuid then true
    when s.id = pg_temp.u(3)::uuid then a in ('stock.receive', 'stock.view', 'stock.issue')
    else a in ('stock.cost_view', 'stock.view') end, 'all', s.id
from public.staff s cross join unnest(array['stock.view','stock.cost_view','stock.receive','stock.issue','stock.project.maintain']) a
where s.id::text like '98000000-%' and s.role = 'sale'
on conflict (staff_id, action) do update set enabled = excluded.enabled, scope = 'all';

delete from private.stock_cost_rows;
update private.stock_settings set cutover_date = null, vat_rate_bp = 700, opening_confirmed_at = null, cutover_locked_at = null where id;
insert into public.projects (id, code, brand, origin, site_name, created_by, create_request_id)
select pg_temp.p(n), private.walkin_next_project_code('BKP'), 'BAAN_KUNAPAP', 'stock', 'Pay P' || n, pg_temp.u(1)::uuid, gen_random_uuid()
from generate_series(1, 2) n;
insert into public.projects (id, code, brand, origin, site_name, created_by, create_request_id, status, cancelled_at, cancelled_by, cancel_request_id, cancel_reason)
values (pg_temp.p(3), private.walkin_next_project_code('BKP'), 'BAAN_KUNAPAP', 'stock', 'Pay P3 cancelled', pg_temp.u(1)::uuid, gen_random_uuid(),
  'cancelled', now(), pg_temp.u(1)::uuid, gen_random_uuid(), 'fixture');
insert into private.stock_project_plots (id, project_id, name, created_by) values
 ('98700000-0000-4000-a000-000000000001', pg_temp.p(1), 'Plot one', pg_temp.u(1)::uuid),
 ('98700000-0000-4000-a000-000000000002', pg_temp.p(2), 'Plot two', pg_temp.u(1)::uuid);
insert into private.stock_suppliers (id, name, created_by) values ('98400000-0000-4000-a000-000000000001', 'Pay supplier', pg_temp.u(1)::uuid);
insert into private.stock_units (id, label) values ('98200000-0000-4000-a000-000000000001', 'fixture pay unit');
insert into private.stock_products (id, name, unit_id, created_by)
values ('98300000-0000-4000-a000-000000000001', 'Pay cement', '98200000-0000-4000-a000-000000000001', pg_temp.u(1)::uuid);
insert into private.stock_expense_categories (id, label, is_active) values ('98500000-0000-4000-a000-000000000001', 'fixture pay inactive', false);
-- P1 gets a sales case for the executive summary.
insert into public.leads(id, brand, first_name, last_name, phone, owner_id, created_by, create_request_id, create_payload_hash, privacy_mode)
values ('98800000-0000-4000-a000-000000000001', 'BAAN_KUNAPAP', 'Fixture', 'pay', '0000000000', pg_temp.u(1)::uuid, pg_temp.u(1)::uuid, gen_random_uuid(), repeat('0', 64), 'synthetic');
insert into private.sales_customers(id, brand, full_name, created_by) values ('98810000-0000-4000-a000-000000000001', 'BAAN_KUNAPAP', 'Fixture pay', pg_temp.u(1)::uuid);
insert into private.sales_cases(id, code, brand, lead_id, project_id, customer_id, responsible_id, status, customer_snapshot, created_by)
values ('98820000-0000-4000-a000-000000000001', 'PAY-P1', 'BAAN_KUNAPAP', '98800000-0000-4000-a000-000000000001', pg_temp.p(1),
  '98810000-0000-4000-a000-000000000001', pg_temp.u(1)::uuid, 'draft', '{"full_name":"Fixture pay"}', pg_temp.u(1)::uuid);

-- Catalog: 58 codes; the existing labour row keeps its label and stands for 51043-9.
do $$ begin
  perform pg_temp.ok((select count(*) from private.stock_expense_categories where account_code is not null) = 58, '58 account codes');
  perform pg_temp.ok((select label = 'ค่าแรง' and cost_group = 'labour' from private.stock_expense_categories where account_code = '51043-9'), 'labour row took 51043-9');
  perform pg_temp.ok((select jsonb_object_agg(cost_group, n) from (select cost_group, count(*) n from private.stock_expense_categories
    where account_code is not null group by cost_group) g) = '{"labour":6,"material":2,"other":50}', 'codes by group');
  perform pg_temp.expect_error($q$select 'NOPE'::private.company_code$q$, '23514');
end $$;

set local role authenticated;
-- Direct table access is refused for both API roles.
do $$ declare t text;
begin
  foreach t in array array['private.project_payments', 'private.project_payment_files', 'private.stock_cost_live', 'private.stock_cost_rows'] loop
    perform pg_temp.expect_error('select * from ' || t, '42501');
    perform pg_temp.expect_error('delete from ' || t, case when t like '%_live' then '55000' else '42501' end);
  end loop;
end $$;
set local role anon;
do $$ declare t text;
begin
  foreach t in array array['private.project_payments', 'private.project_payment_files', 'private.stock_cost_live'] loop
    perform pg_temp.expect_error('select * from ' || t, '42501');
  end loop;
  perform pg_temp.expect_error('select public.stock_cost_projects()', '42501');
  perform pg_temp.expect_error('select public.stock_cost_list(gen_random_uuid())', '42501');
end $$;
set local role authenticated;

-- Permissions.
do $$
declare v_u int; v_sql text;
  v_record text := format($q$select public.stock_record_project_payment(%L, null, %L, 'Worker A', null, %L, null, '100', '0', null, false, gen_random_uuid())$q$,
    pg_temp.p(1), pg_temp.cat('51043'), pg_temp.today());
begin
  perform pg_temp.as_user(pg_temp.u(3));
  foreach v_sql in array array[v_record, 'select public.stock_payment_choices()', 'select public.stock_project_payment(gen_random_uuid())',
    'select public.stock_cost_projects()', 'select public.stock_cost_list()', format('select public.stock_cost_list(%L)', pg_temp.p(1)),
    $q$select public.stock_add_expense_sub_type('x', 'other', null, gen_random_uuid())$q$,
    'select public.stock_payment_files(gen_random_uuid())',
    $q$select public.stock_attach_payment_file(gen_random_uuid(), 'x', gen_random_uuid())$q$,
    $q$select public.stock_detach_payment_file(gen_random_uuid(), 'x', gen_random_uuid())$q$] loop
    perform pg_temp.expect_error(v_sql, '42501', 'sales_permission_denied');
  end loop;
  perform pg_temp.expect_error($q$select public.stock_reverse_project_payment(gen_random_uuid(), 'x', gen_random_uuid())$q$, '42501', 'executive_required');
  perform pg_temp.as_user(pg_temp.u(4));
  foreach v_sql in array array[v_record, $q$select public.stock_add_expense_sub_type('x', 'other', null, gen_random_uuid())$q$,
    $q$select public.stock_attach_payment_file(gen_random_uuid(), 'x', gen_random_uuid())$q$] loop
    perform pg_temp.expect_error(v_sql, '42501', 'sales_permission_denied');
  end loop;
  perform public.stock_cost_projects();
  perform pg_temp.ok((select count(*) from jsonb_array_elements(public.stock_payment_choices()->'sub_types') t
    where t->>'account_code' = '51043' and t->>'cost_group' = 'labour' and t->>'label' is not null) = 1, 'sub-type choices');
  perform pg_temp.expect_error('select public.stock_project_payment(gen_random_uuid())', '42501', 'payment_unavailable');
end $$;

-- Sub-types: Staff adds, only the Executive renames or regroups; the current four-argument caller keeps group and code.
do $$
declare v_id uuid; v_r jsonb;
begin
  perform pg_temp.as_user(pg_temp.u(2));
  v_id := (public.stock_add_expense_sub_type(' Extra labour ', 'labour', '59999-1', gen_random_uuid())->>'id')::uuid;
  perform pg_temp.expect_error(format($q$select public.stock_save_expense_category(%L, 'Renamed', true, gen_random_uuid())$q$, v_id), '42501', 'executive_required');
  perform pg_temp.expect_error($q$select public.stock_add_expense_sub_type('extra LABOUR', 'labour', null, gen_random_uuid())$q$, '23505', 'duplicate_expense_category');
  perform pg_temp.expect_error($q$select public.stock_add_expense_sub_type('Other name', 'labour', '59999-1', gen_random_uuid())$q$, '23505', 'duplicate_account_code');
  perform pg_temp.expect_error($q$select public.stock_add_expense_sub_type('Bad code', 'labour', '5999', gen_random_uuid())$q$, '22023', 'invalid_account_code');
  perform pg_temp.expect_error($q$select public.stock_add_expense_sub_type('Bad group', 'wages', null, gen_random_uuid())$q$, '22023', 'invalid_expense_category');
  perform pg_temp.as_user(pg_temp.u(1));
  perform public.stock_save_expense_category(v_id, 'Extra labour 2', true, gen_random_uuid());
  perform pg_temp.ok(pg_temp.q(format('select cost_group || account_code from private.stock_expense_categories where id = %L', v_id)) = 'labour59999-1', 'rename keeps group and code');
  perform public.stock_save_expense_category(v_id, 'Extra labour 2', true, gen_random_uuid(), 'other', '');
  perform pg_temp.ok(pg_temp.q(format('select cost_group || coalesce(account_code, ''-'') from private.stock_expense_categories where id = %L', v_id)) = 'other-', 'regroup and clear code');
end $$;

-- Company and type of a Project.
do $$
declare v_v bigint; v_req uuid := gen_random_uuid(); v_r jsonb;
  v_sql constant text := 'select public.stock_set_project_cost_info(%L, %s, %L, %L, gen_random_uuid())';
begin
  perform pg_temp.as_user(pg_temp.u(2));
  v_v := pg_temp.q(format('select version from public.projects where id = %L', pg_temp.p(1)))::bigint;
  perform pg_temp.expect_error(format(v_sql, pg_temp.p(1), v_v, 'development', null), '22023', 'invalid_project_cost_info');
  perform pg_temp.expect_error(format(v_sql, pg_temp.p(1), v_v, 'customer_house', 'THARNTHONG'), '22023', 'invalid_project_cost_info');
  perform pg_temp.expect_error(format(v_sql, pg_temp.p(1), v_v, null, 'BAAN_KUNAPAP'), '22023', 'invalid_project_cost_info');
  v_r := public.stock_set_project_cost_info(pg_temp.p(1), v_v, 'development', 'BAAN_KUNAPAP', v_req);
  perform pg_temp.ok(public.stock_set_project_cost_info(pg_temp.p(1), v_v, 'development', 'BAAN_KUNAPAP', v_req) = v_r, 'replayed');
  perform pg_temp.expect_error(format(v_sql, pg_temp.p(1), v_v, 'customer_house', null), 'PT409', 'stale_project');
  select o into v_r from jsonb_array_elements(public.stock_project_options()) o where o->>'id' = pg_temp.p(1)::text;
  perform pg_temp.ok(v_r->>'cost_kind' = 'development' and v_r->>'cost_company' = 'BAAN_KUNAPAP', 'options carry both');
  perform public.stock_set_project_cost_info(pg_temp.p(2), pg_temp.q(format('select version from public.projects where id = %L', pg_temp.p(2)))::bigint,
    'customer_house', null, gen_random_uuid());
  perform pg_temp.as_user(pg_temp.u(4));
  perform pg_temp.expect_error(format(v_sql, pg_temp.p(1), v_v, 'customer_house', null), '42501', 'sales_permission_denied');
end $$;

-- Recording: the three withholding cases, ledger = gross, paid = net.
create temp table made(n int, id uuid);
grant all on made to authenticated;
do $$
declare v_req uuid := gen_random_uuid(); v_id uuid; v_r jsonb;
  v_args constant text := 'select public.stock_record_project_payment(%L, %L, %L, %L, %L, %L, %L, %L, %L, %L, false, gen_random_uuid())';
begin
  perform pg_temp.as_user(pg_temp.u(2));
  v_id := pg_temp.pay(pg_temp.p(1), '51043', 'Worker A', '150000', '0', null, false, v_req);
  insert into made values (1, v_id);
  insert into made values (2, pg_temp.pay(pg_temp.p(1), '51043-9', 'Worker B', '8390500', '259500', pg_temp.today() - 40,
    p_plot => '98700000-0000-4000-a000-000000000001', p_paid => pg_temp.today() - 41));
  insert into made values (3, pg_temp.pay(pg_temp.p(1), '51043-1', 'Worker C', '800000', '24742'));
  perform pg_temp.ok(pg_temp.q('select string_agg(pre_vat_cents || ''/'' || vat_cents, '','' order by pre_vat_cents) from private.stock_cost_rows where payment_id is not null')
    = '150000/0,824742/0,8650000/0', 'ledger holds gross');
  -- Replay posts once; a changed payload is refused.
  perform pg_temp.ok(pg_temp.pay(pg_temp.p(1), '51043', 'Worker A', '150000', '0', null, false, v_req) = v_id, 'replay returns the same payment');
  perform pg_temp.ok(pg_temp.q(format('select count(*) from private.project_payments where project_id = %L', pg_temp.p(1))) = '3', 'posted once');
  perform pg_temp.expect_error(format($q$select pg_temp.pay(%L, '51043', 'Worker A', '150001', '0', null, false, %L)$q$, pg_temp.p(1), v_req), '22023', 'request_conflict');
  -- Duplicate: same Project, payee (spacing and case aside), claim date and net.
  perform pg_temp.expect_error(format($q$select pg_temp.pay(%L, '51091', '  worker   a ', '150000')$q$, pg_temp.p(1)), '22023', 'duplicate_project_payment');
  insert into made values (4, pg_temp.pay(pg_temp.p(1), '51091', '  worker   a ', '150000', '0', null, true));
  -- Refusals.
  perform pg_temp.expect_error(format(v_args, pg_temp.p(1), null, pg_temp.cat('51043'), 'W', null, pg_temp.today() + 1, null, '1', '0', null), '22023', 'invalid_payment_date');
  perform pg_temp.expect_error(format(v_args, pg_temp.p(1), null, pg_temp.cat('51043'), 'W', null, pg_temp.today() - 1, pg_temp.today() + 1, '1', '0', null), '22023', 'invalid_payment_date');
  perform pg_temp.expect_error(format(v_args, pg_temp.p(1), '98700000-0000-4000-a000-000000000002', pg_temp.cat('51043'), 'W', null, pg_temp.today(), null, '1', '0', null), '22023', 'invalid_plot');
  perform pg_temp.expect_error(format(v_args, pg_temp.p(1), null, '98500000-0000-4000-a000-000000000001', 'W', null, pg_temp.today(), null, '1', '0', null), '22023', 'invalid_expense_category');
  perform pg_temp.expect_error(format(v_args, pg_temp.p(3), null, pg_temp.cat('51043'), 'W', null, pg_temp.today(), null, '1', '0', null), '22023', 'project_cancelled');
  perform pg_temp.expect_error(format(v_args, gen_random_uuid(), null, pg_temp.cat('51043'), 'W', null, pg_temp.today(), null, '1', '0', null), '42501', 'project_unavailable');
  perform pg_temp.expect_error(format(v_args, pg_temp.p(1), null, pg_temp.cat('51043'), '  ', null, pg_temp.today(), null, '1', '0', null), '22023', 'invalid_payment');
  perform pg_temp.expect_error(format(v_args, pg_temp.p(1), null, pg_temp.cat('51043'), 'W', repeat('x', 501), pg_temp.today(), null, '1', '0', null), '22023', 'invalid_payment');
  perform pg_temp.expect_error(format(v_args, pg_temp.p(1), null, pg_temp.cat('51043'), 'W', null, pg_temp.today(), null, '0', '0', null), '22023', 'invalid_payment');
  perform pg_temp.expect_error(format(v_args, pg_temp.p(1), null, pg_temp.cat('51043'), 'W', null, pg_temp.today(), null, '1', '-1', null), '22023', 'invalid_payment');
  perform pg_temp.expect_error(format(v_args, pg_temp.p(1), null, pg_temp.cat('51043'), 'W', null, pg_temp.today(), null, '1', '0', 'ACME'), '22023', 'invalid_payment');
end $$;

-- A bill with only Project lines confirms before the opening count; a mixed or warehouse-discount bill still waits.
do $$
declare v_save jsonb; v_lines jsonb; v_hdr jsonb := jsonb_build_object('supplier_id', '98400000-0000-4000-a000-000000000001',
  'supplier_bill_no', 'PAY-1', 'bill_date', pg_temp.today(), 'vat_mode', 'none', 'invoice_vat_cents', '0');
begin
  perform pg_temp.as_user(pg_temp.u(2));
  v_lines := jsonb_build_array(
    jsonb_build_object('kind', 'material', 'product_id', '98300000-0000-4000-a000-000000000001', 'quantity', '2', 'unit_price_centi', '500000', 'project_id', pg_temp.p(1)),
    jsonb_build_object('kind', 'expense', 'expense_category_id', pg_temp.cat('51097'), 'quantity', '1', 'unit_price_centi', '300000', 'project_id', pg_temp.p(1)),
    jsonb_build_object('kind', 'discount', 'discount_cents', '1000', 'project_id', pg_temp.p(1)));
  v_save := public.stock_save_bill_draft(null, null, v_hdr, v_lines || jsonb_build_array(
    jsonb_build_object('kind', 'expense', 'expense_category_id', pg_temp.cat('51097'), 'quantity', '1', 'unit_price_centi', '100')), gen_random_uuid());
  perform pg_temp.expect_error(format('select public.stock_confirm_bill(%L, %s, false, null, null, gen_random_uuid())', v_save->>'id', v_save->>'version'),
    '22023', 'opening_required');
  perform public.stock_delete_bill_draft((v_save->>'id')::uuid, (v_save->>'version')::bigint, gen_random_uuid());
  v_save := public.stock_save_bill_draft(null, null, v_hdr, v_lines, gen_random_uuid());
  perform public.stock_confirm_bill((v_save->>'id')::uuid, (v_save->>'version')::bigint, false, null, null, gen_random_uuid());
end $$;

-- Reads: group totals = their rows = the ledger; months add up; executive summary by group.
do $$
declare v jsonb; v_g text; v_rows jsonb; v_sum bigint; v_all jsonb; v_cost jsonb;
begin
  perform pg_temp.as_user(pg_temp.u(2));
  v := public.stock_cost_list(pg_temp.p(1), p_limit => 200);
  perform pg_temp.ok((v->>'row_count')::int = 7 and jsonb_array_length(v->'rows') = 7, '7 rows: ' || (v->>'row_count'));
  foreach v_g in array array['labour', 'material', 'other'] loop
    v_rows := public.stock_cost_list(pg_temp.p(1), p_group => v_g, p_limit => 200);
    perform pg_temp.ok((v->'groups'->v_g->>'amount_cents')::bigint = (select coalesce(sum((r->>'amount_cents')::bigint), 0) from jsonb_array_elements(v_rows->'rows') r)
      and (v->'groups'->v_g->>'gross_cents')::bigint = (select coalesce(sum((r->>'gross_cents')::bigint), 0) from jsonb_array_elements(v_rows->'rows') r)
      and (v->'groups'->v_g->>'withheld_cents')::bigint = (select coalesce(sum((r->>'withheld_cents')::bigint), 0) from jsonb_array_elements(v_rows->'rows') r)
      and (v->'groups'->v_g->>'count')::int = jsonb_array_length(v_rows->'rows'), v_g || ' totals = rows: ' || (v->'groups')::text);
    perform pg_temp.ok((v->'groups'->v_g->>'amount_cents')::bigint = (select coalesce(sum((m->>'amount_cents')::bigint), 0) from jsonb_array_elements(v_rows->'months') m), v_g || ' months add up');
  end loop;
  select sum((value->>'gross_cents')::bigint) into v_sum from jsonb_each(v->'groups');
  perform pg_temp.ok(v_sum = pg_temp.q(format('select sum(pre_vat_cents + vat_cents) from private.stock_cost_rows where project_id = %L', pg_temp.p(1)))::bigint, 'groups = ledger');
  -- labour 150000+8390500+150000; material 800000+cement 10000+supplies 3000; other = discount.
  perform pg_temp.ok(v->'groups'->'labour'->>'amount_cents' = '8690500' and v->'groups'->'material'->>'amount_cents' = '813000'
    and v->'groups'->'other'->>'amount_cents' = '-1000', 'group amounts: ' || (v->'groups')::text);
  perform pg_temp.ok(jsonb_array_length(v->'months') = 2, 'two months: ' || (v->'months')::text);
  select r into v_cost from jsonb_array_elements(v->'rows') r where r->>'payee' = 'Worker B';
  perform pg_temp.ok(v_cost->>'source' = 'payment' and v_cost->>'account_code' = '51043-9' and v_cost->>'plot_name' = 'Plot one'
    and v_cost->>'cost_date' = (pg_temp.today() - 40)::text and v->'rows'->6 = v_cost, 'payment row, oldest last: ' || v_cost::text);
  perform pg_temp.ok((select count(*) from jsonb_array_elements(v->'rows') r where r->>'source' = 'bill' and r->>'payee' = 'Pay supplier' and r->>'doc_number' is not null) = 3, 'bill rows');
  perform pg_temp.ok((public.stock_cost_list(pg_temp.p(1), p_search => 'worker b')->>'row_count')::int = 1
    and (public.stock_cost_list(pg_temp.p(1), p_category_id => pg_temp.cat('51043'))->>'row_count')::int = 1, 'search and sub-type filter');
  perform pg_temp.ok(jsonb_array_length(public.stock_cost_list(pg_temp.p(1), p_limit => 2, p_offset => 6)->'rows') = 1, 'paging');
  perform pg_temp.ok(jsonb_array_length(public.stock_cost_list(pg_temp.p(1), p_group => 'labour')->'sub_types') = 3, 'labour sub-types');
  perform pg_temp.expect_error(format($q$select public.stock_cost_list(%L, p_group => 'wages')$q$, pg_temp.p(1)), '22023', 'invalid_report_filter');
  perform pg_temp.expect_error(format($q$select public.stock_cost_list(%L, p_limit => 1001)$q$, pg_temp.p(1)), '22023', 'invalid_report_filter');
  select a into v_all from jsonb_array_elements(public.stock_cost_projects()) a where a->>'id' = pg_temp.p(1)::text;
  perform pg_temp.ok(v_all->>'labour_cents' = '8690500' and v_all->>'material_cents' = '813000' and v_all->>'total_cents' = '9502500'
    and (v_all->>'row_count')::int = 7 and v_all->>'cost_kind' = 'development', 'all Projects: ' || v_all::text);
  perform pg_temp.ok((select sum((y->>'amount_cents')::bigint) = 9502500 and sum((y->>'count')::int) = 7 from jsonb_array_elements(v->'payees') y), 'payees = groups: ' || (v->'payees')::text);

  -- Every Project at once: the list equals the per-Project summary, and each row names its own Project.
  perform pg_temp.pay(pg_temp.p(2), '51043-9', 'Worker B', '500000');
  v_all := public.stock_cost_list();
  perform pg_temp.ok((select sum((value->>'amount_cents')::bigint) from jsonb_each(v_all->'groups'))
      = (select sum((a->>'total_cents')::bigint) from jsonb_array_elements(public.stock_cost_projects()) a)
    and (v_all->>'row_count')::int = (select sum((a->>'row_count')::int) from jsonb_array_elements(public.stock_cost_projects()) a), 'list = summary: ' || (v_all->'groups')::text);
  v_all := public.stock_cost_list(p_payee => 'Worker B');
  perform pg_temp.ok((v_all->>'row_count')::int = 2 and jsonb_array_length(v_all->'payees') = 1
    and v_all->'payees'->0->>'amount_cents' = '8890500' and v_all->'payees'->0->>'last_date' = pg_temp.today()::text, 'one payee, two Projects: ' || (v_all->'payees')::text);
  perform pg_temp.ok(v_all->'rows'->0->>'project_id' = pg_temp.p(2)::text and v_all->'rows'->0->>'site_name' = 'Pay P2'
    and v_all->'rows'->0->>'cost_kind' = 'customer_house' and v_all->'rows'->0->>'cost_company' is null
    and v_all->'rows'->1->>'project_id' = pg_temp.p(1)::text and v_all->'rows'->1->>'cost_company' = 'BAAN_KUNAPAP'
    and v_all->'rows'->1->>'project_code' like 'BKP%', 'rows name their Project: ' || (v_all->'rows')::text);
  v_all := public.stock_cost_list(p_company => 'BAAN_KUNAPAP', p_payee => 'Worker B');
  perform pg_temp.ok((v_all->>'row_count')::int = 1 and v_all->'rows'->0->>'project_id' = pg_temp.p(1)::text, 'by company');
  v_all := public.stock_cost_list(p_kind => 'customer_house', p_payee => 'Worker B');
  perform pg_temp.ok((v_all->>'row_count')::int = 1 and v_all->'rows'->0->>'project_id' = pg_temp.p(2)::text, 'by type');
  perform pg_temp.ok((public.stock_cost_list(p_search => 'pay p2')->>'row_count')::int = 1, 'search by Project name');
  perform pg_temp.expect_error(format('select public.stock_cost_list(%L)', gen_random_uuid()), '42501', 'project_unavailable');

  v_cost := public.stock_project_cost(pg_temp.p(1));
  perform pg_temp.ok(v_cost->'totals'->>'paid_cents' = '9502500', 'project page paid is net: ' || (v_cost->'totals')::text);
  perform pg_temp.ok((select count(*) from jsonb_array_elements(v_cost->'rows') r where r->>'doc_kind' = 'payment' and r->>'doc_number' is null
    and r->>'doc_id' is not null and r->>'label' is not null) = 4, 'payment rows on the project page');
  -- Same groups as the executive summary below, with the discount on its own (20270108100000).
  perform pg_temp.ok(v_cost->'totals' @> '{"labour_cents":"8950000","material_cents":"837742","other_cents":"0","expense_cents":"8950000","discount_cents":"-1000"}', 'project page groups: ' || (v_cost->'totals')::text);
  perform pg_temp.ok((select bool_and((v_cost->'totals'->>k)::bigint = (select sum((g->>k)::bigint) from jsonb_array_elements(v_cost->'plots') g))
    from unnest(array['labour_cents','material_cents','other_cents','expense_cents','discount_cents']) k), 'project page groups: plots sum to totals');

  perform pg_temp.as_user(pg_temp.u(1));
  select e->'cost' into v_cost from jsonb_array_elements(public.sales_executive_summary(null, null)) e where e->>'code' = 'PAY-P1';
  -- The ledger holds gross: labour 150000+8650000+150000, material 824742+10000+3000.
  perform pg_temp.ok(v_cost = '{"labour":"8950000","material":"837742","other":"-1000"}', 'executive summary: ' || v_cost::text);
end $$;

-- Evidence files: path gate and the RPCs (a storage object stands in for the upload).
reset role;
insert into storage.objects(bucket_id, name, metadata)
select 'stock-evidence', id || '/payment/98900000-0000-4000-a000-000000000001.pdf', '{"mimetype":"application/pdf","size":10}' from made where n = 1;
set local role authenticated;
do $$
declare v_id uuid; v_path text; v_file uuid;
begin
  select id into v_id from made where n = 1;
  v_path := v_id || '/payment/98900000-0000-4000-a000-000000000001.pdf';
  perform pg_temp.as_user(pg_temp.u(2));
  perform pg_temp.expect_error(format('select public.stock_attach_payment_file(%L, %L, gen_random_uuid())', (select id from made where n = 2), v_path), '22023', 'evidence_required');
  v_file := (public.stock_attach_payment_file(v_id, v_path, gen_random_uuid())->>'id')::uuid;
  perform pg_temp.ok(jsonb_array_length(public.stock_payment_files(v_id)->'files') = 1, 'file listed');
  perform pg_temp.expect_error(format($q$select public.stock_detach_payment_file(%L, 'wrong', gen_random_uuid())$q$, v_file), '42501', 'executive_required');
  perform pg_temp.as_user(pg_temp.u(3));
  perform pg_temp.ok(not exists (select 1 from storage.objects where name = v_path), 'no cost view: object hidden');
  perform pg_temp.as_user(pg_temp.u(1));
  perform public.stock_detach_payment_file(v_file, 'wrong file', gen_random_uuid());
  perform pg_temp.ok(jsonb_array_length(public.stock_payment_files(v_id)->'files') = 0, 'detached');
end $$;

-- Reversal: nets to 0, leaves no row, once only.
do $$
declare v_id uuid; v_req uuid := gen_random_uuid(); v jsonb;
begin
  select id into v_id from made where n = 2;
  perform pg_temp.as_user(pg_temp.u(2));
  perform pg_temp.expect_error(format($q$select public.stock_reverse_project_payment(%L, 'x', gen_random_uuid())$q$, v_id), '42501', 'executive_required');
  perform pg_temp.as_user(pg_temp.u(1));
  perform pg_temp.expect_error(format($q$select public.stock_reverse_project_payment(%L, '  ', gen_random_uuid())$q$, v_id), '22023', 'invalid_reason');
  perform pg_temp.ok((public.stock_project_payment(v_id)->>'can_reverse')::boolean, 'Executive may reverse');
  perform public.stock_reverse_project_payment(v_id, 'keyed twice', v_req);
  perform public.stock_reverse_project_payment(v_id, 'keyed twice', v_req);
  perform pg_temp.expect_error(format($q$select public.stock_reverse_project_payment(%L, 'again', gen_random_uuid())$q$, v_id), '22023', 'already_reversed');
  perform pg_temp.ok(pg_temp.q(format('select sum(pre_vat_cents) || ''/'' || count(*) from private.stock_cost_rows where payment_id = %L', v_id)) = '0/2', 'ledger nets to 0');
  v := public.stock_project_payment(v_id);
  perform pg_temp.ok((select count(*) filter (where n = 'Worker B') = 1 and count(*) = count(distinct n)
    from jsonb_array_elements_text(public.stock_payment_choices()->'payees') n), 'each payee name offered once');
  perform pg_temp.ok(not (v->>'can_reverse')::boolean and v->>'reverse_reason' = 'keyed twice' and v->>'payee' = 'Worker B'
    and v->>'gross_cents' = ((v->>'net_cents')::bigint + (v->>'withheld_cents')::bigint)::text, 'reversed payment stays readable: ' || v::text);
  v := public.stock_cost_list(pg_temp.p(1), p_limit => 200);
  perform pg_temp.ok((v->>'row_count')::int = 6 and not exists (select 1 from jsonb_array_elements(v->'rows') r where r->>'payee' = 'Worker B')
    and v->'groups'->'labour'->>'amount_cents' = '300000' and v->'groups'->'labour'->>'withheld_cents' = '0'
    and jsonb_array_length(v->'months') = 1, 'reversed payment is out: ' || v::text);
  perform pg_temp.ok(public.stock_project_cost(pg_temp.p(1))->'totals'->>'paid_cents' = '1112000', 'project page after reversal: ' || (public.stock_project_cost(pg_temp.p(1))->'totals')::text);
  -- The same payment may be recorded again without an acknowledgement.
  perform pg_temp.pay(pg_temp.p(1), '51043-9', 'Worker B', '8390500', '259500', pg_temp.today() - 40);
end $$;

-- Waiting payments (ADR 0094 decisions 12 and 13): a cost from the day they are recorded, paid money only after settling.
do $$
declare v_id uuid; v_req uuid := gen_random_uuid(); v jsonb; v_before jsonb; v_cost jsonb; v_summary jsonb;
  v_record text := format($q$select public.stock_record_project_payment(%L, null, %L, 'Worker W', null, %L, %%L, '50000', '0', null, false, gen_random_uuid(), p_is_paid => %%L)$q$,
    pg_temp.p(1), pg_temp.cat('51043'), pg_temp.today() - 3);
begin
  perform pg_temp.as_user(pg_temp.u(1));
  v_summary := public.sales_executive_summary(pg_temp.today() - 60, pg_temp.today());
  perform pg_temp.as_user(pg_temp.u(2));
  v_before := public.stock_cost_list(pg_temp.p(1));
  v_cost := public.stock_project_cost(pg_temp.p(1))->'totals';
  perform pg_temp.ok(v_cost->>'unpaid_cents' = '0' and v_before->'groups'->'labour'->>'unpaid_count' = '0', 'nothing waiting yet');
  perform pg_temp.expect_error(format(v_record, pg_temp.today() - 1, false), '22023', 'invalid_payment_date');
  perform pg_temp.expect_error(format(v_record, null, null), '22023', 'invalid_payment');
  v_id := (public.stock_record_project_payment(pg_temp.p(1), null, pg_temp.cat('51043'), 'Worker W', null, pg_temp.today() - 3, null, '48500', '1500', null, false,
    gen_random_uuid(), p_is_paid => false)->>'id')::uuid;

  v := public.stock_cost_list(pg_temp.p(1));
  perform pg_temp.ok((v->'groups'->'labour'->>'amount_cents')::bigint = (v_before->'groups'->'labour'->>'amount_cents')::bigint + 48500
    and v->'groups'->'labour'->>'unpaid_cents' = '48500' and v->'groups'->'labour'->>'unpaid_count' = '1'
    and v->'groups'->'material'->>'unpaid_cents' = '0', 'waiting is in the group and beside it: ' || (v->'groups')::text);
  perform pg_temp.ok((select t->>'unpaid_cents' = '48500' and t->>'unpaid_count' = '1' from jsonb_array_elements(v->'sub_types') t where t->>'account_code' = '51043'), 'sub-type part');
  v := public.stock_cost_list(pg_temp.p(1), p_unpaid_only => true);
  perform pg_temp.ok((v->>'row_count')::int = 1 and not (v->'rows'->0->>'is_paid')::boolean and v->'rows'->0->>'doc_id' = v_id::text
    and v->'payees'->0->>'payee' = 'Worker W' and v->'months'->0->>'amount_cents' = '48500'
    and v->'groups'->'material'->>'amount_cents' = v_before->'groups'->'material'->>'amount_cents', 'only waiting rows, groups stay whole: ' || v::text);
  perform pg_temp.ok((select a->>'unpaid_cents' = '48500' from jsonb_array_elements(public.stock_cost_projects()) a where a->>'id' = pg_temp.p(1)::text), 'all Projects: waiting');
  v := public.stock_project_cost(pg_temp.p(1))->'totals';
  perform pg_temp.ok(v->>'paid_cents' = v_cost->>'paid_cents' and v->>'unpaid_cents' = '48500'
    and (v->>'pre_vat_cents')::bigint = (v_cost->>'pre_vat_cents')::bigint + 50000, 'Project page: cost now, paid later: ' || v::text);
  perform pg_temp.ok((select sum((g->>'unpaid_cents')::bigint) from jsonb_array_elements(public.stock_project_cost(pg_temp.p(1))->'plots') g) = 48500, 'Project page: waiting per plot');
  perform pg_temp.as_user(pg_temp.u(1));
  perform pg_temp.ok(public.sales_executive_summary(pg_temp.today() - 60, pg_temp.today()) <> v_summary, 'the executive summary counts it from recording');
  v_summary := public.sales_executive_summary(pg_temp.today() - 60, pg_temp.today());

  -- Settling: the grants of recording, never a future date, once, and a repeated request changes nothing.
  perform pg_temp.as_user(pg_temp.u(3));
  perform pg_temp.expect_error(format('select public.stock_settle_project_payment(%L, %L, gen_random_uuid())', v_id, pg_temp.today()), '42501', 'sales_permission_denied');
  perform pg_temp.as_user(pg_temp.u(4));
  perform pg_temp.ok(not (public.stock_project_payment(v_id)->>'can_settle')::boolean, 'cost view alone may not settle');
  perform pg_temp.expect_error(format('select public.stock_settle_project_payment(%L, %L, gen_random_uuid())', v_id, pg_temp.today()), '42501', 'sales_permission_denied');
  perform pg_temp.as_user(pg_temp.u(2));
  perform pg_temp.ok((public.stock_project_payment(v_id)->>'can_settle')::boolean, 'staff may settle');
  perform pg_temp.expect_error(format('select public.stock_settle_project_payment(%L, %L, gen_random_uuid())', v_id, pg_temp.today() + 1), '22023', 'invalid_payment_date');
  perform pg_temp.expect_error(format('select public.stock_settle_project_payment(%L, null, gen_random_uuid())', v_id), '22023', 'invalid_payment_date');
  perform pg_temp.expect_error('select public.stock_settle_project_payment(gen_random_uuid(), current_date, gen_random_uuid())', '42501', 'payment_unavailable');
  perform public.stock_settle_project_payment(v_id, pg_temp.today() - 1, v_req);
  perform public.stock_settle_project_payment(v_id, pg_temp.today() - 1, v_req);
  perform pg_temp.expect_error(format('select public.stock_settle_project_payment(%L, %L, gen_random_uuid())', v_id, pg_temp.today()), '22023', 'payment_already_settled');
  v := public.stock_project_payment(v_id);
  perform pg_temp.ok((v->>'is_paid')::boolean and v->>'paid_on' = (pg_temp.today() - 1)::text and v->>'settled_at' is not null
    and v->>'settled_by_name' is not null and not (v->>'can_settle')::boolean, 'who and when are kept: ' || v::text);
  perform pg_temp.ok((public.stock_cost_list(pg_temp.p(1), p_unpaid_only => true)->>'row_count')::int = 0
    and (public.stock_project_cost(pg_temp.p(1))->'totals'->>'paid_cents')::bigint = (v_cost->>'paid_cents')::bigint + 48500, 'now it is paid money');
  perform pg_temp.ok(pg_temp.q(format('select count(*) from private.stock_cost_rows where payment_id = %L', v_id)) = '1', 'settling writes no ledger row');
  perform pg_temp.ok(pg_temp.q(format($q$select count(*) from private.sales_events where action = 'stock.project_payment.settle' and detail->>'entity_id' = %L$q$, v_id)) = '1', 'one event');
  perform pg_temp.as_user(pg_temp.u(1));
  perform pg_temp.ok(public.sales_executive_summary(pg_temp.today() - 60, pg_temp.today()) = v_summary, 'settling does not move the executive summary');

  -- A waiting payment that was a mistake is reversed, and cannot be settled after that.
  perform pg_temp.as_user(pg_temp.u(2));
  v_id := (public.stock_record_project_payment(pg_temp.p(1), null, pg_temp.cat('51043'), 'Worker X', null, pg_temp.today(), null, '700', '0', null, false,
    gen_random_uuid(), p_is_paid => false)->>'id')::uuid;
  perform pg_temp.as_user(pg_temp.u(1));
  perform public.stock_reverse_project_payment(v_id, 'not owed', gen_random_uuid());
  perform pg_temp.expect_error(format('select public.stock_settle_project_payment(%L, %L, gen_random_uuid())', v_id, pg_temp.today()), '22023', 'already_reversed');
  perform pg_temp.ok(public.stock_project_cost(pg_temp.p(1))->'totals'->>'unpaid_cents' = '0'
    and (public.stock_cost_list(pg_temp.p(1), p_unpaid_only => true)->>'row_count')::int = 0, 'a reversed waiting payment is not owed');
end $$;

-- The date range bounds the claim or document date, both ends included.
do $$
declare v jsonb; v_all jsonb; v_day date := pg_temp.today() - 40;
begin
  perform pg_temp.as_user(pg_temp.u(2));
  v_all := public.stock_cost_list(pg_temp.p(1));
  v := public.stock_cost_list(pg_temp.p(1), p_from => v_day, p_to => v_day);
  perform pg_temp.ok((v->>'row_count')::int = 1 and v->'rows'->0->>'payee' = 'Worker B' and v->'groups'->'labour'->>'count' = '1'
    and v->'groups'->'material'->>'count' = '0', 'one day, groups follow: ' || v::text);
  perform pg_temp.ok((public.stock_cost_list(pg_temp.p(1), p_to => v_day)->>'row_count')::int
    + (public.stock_cost_list(pg_temp.p(1), p_from => v_day + 1)->>'row_count')::int = (v_all->>'row_count')::int, 'two halves make the whole');
  perform pg_temp.expect_error(format('select public.stock_cost_list(%L, p_from => %L, p_to => %L)', pg_temp.p(1), v_day, v_day - 1), '22023', 'invalid_report_filter');
  perform pg_temp.ok((select a->>'first_date' = v_day::text and a->>'last_date' = pg_temp.today()::text from jsonb_array_elements(public.stock_cost_projects()) a
    where a->>'id' = pg_temp.p(1)::text), 'first and last date for the year list');
end $$;

-- VAT typed from the document (20270108110000): the ledger splits it, paid money includes it, withholding still comes off.
do $$
declare v_id uuid; v_before jsonb; v_after jsonb;
  v_args constant text := 'select public.stock_record_project_payment(%L, null, %L, ''VAT payee'', null, %L, null, ''1040000'', ''30000'', null, false, gen_random_uuid(), p_vat_cents => %L)';
begin
  perform pg_temp.as_user(pg_temp.u(2));
  v_before := public.stock_project_cost(pg_temp.p(1))->'totals';
  v_id := (public.stock_record_project_payment(pg_temp.p(1), null, pg_temp.cat('51043'), 'VAT payee', null, pg_temp.today(), null, '1040000', '30000', null, false,
    gen_random_uuid(), p_vat_cents => '70000')->>'id')::uuid;
  v_after := public.stock_project_cost(pg_temp.p(1))->'totals';
  perform pg_temp.ok((v_after->>'pre_vat_cents')::bigint - (v_before->>'pre_vat_cents')::bigint = 1000000 and (v_after->>'vat_cents')::bigint - (v_before->>'vat_cents')::bigint = 70000
    and (v_after->>'paid_cents')::bigint - (v_before->>'paid_cents')::bigint = 1040000, 'VAT payment on the project page: ' || v_after::text);
  perform pg_temp.ok(public.stock_project_payment(v_id) @> '{"vat_cents":"70000","net_cents":"1040000","withheld_cents":"30000","gross_cents":"1070000"}', 'VAT on the payment page');
  perform pg_temp.ok((select r->>'amount_cents' = '1040000' and r->>'gross_cents' = '1070000' from jsonb_array_elements(public.stock_cost_list(p_payee => 'VAT payee')->'rows') r), 'VAT in the cost list');
  perform pg_temp.expect_error(format(v_args, pg_temp.p(1), pg_temp.cat('51043'), pg_temp.today(), '1070000'), '22023', 'invalid_payment');
  perform pg_temp.expect_error(format(v_args, pg_temp.p(1), pg_temp.cat('51043'), pg_temp.today(), '-1'), '22023', 'invalid_payment');
  perform pg_temp.as_user(pg_temp.u(1));
  perform public.stock_reverse_project_payment(v_id, 'VAT check', gen_random_uuid());
  perform pg_temp.ok(public.stock_project_cost(pg_temp.p(1))->'totals' = v_before, 'a reversed VAT payment nets to 0');
end $$;

select 'PASS: project payments' as result;
rollback;

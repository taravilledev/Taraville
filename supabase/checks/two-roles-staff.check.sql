-- Disposable local PostgreSQL ONLY, after all migrations (supabase db reset on the local stack). Every write is rolled back.
-- ADR 0080: two roles. Stored role 'sale' is shown as Staff and holds 20 capabilities with scope all; five stay with the Executive
-- (refund.approve, receipt.cancel, contract.cancel, contract.amend, website.manage);
-- executive-only work stays closed; the retired role 'staff' is rejected; a job title is a label only, set by an Executive.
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
-- private.sales_allowed as the given user (the function is not callable by the API roles, so this runs as the owner)
create function pg_temp.allowed(p_user text, p_action text, p_case uuid default null) returns boolean language plpgsql as $$
declare v boolean;
begin
  perform set_config('request.jwt.claim.sub', p_user, true);
  v := private.sales_allowed(p_action, p_case);
  return v;
end $$;

-- 1 Staff, 2 Executive, 3 Staff (other person), 4 inactive Staff
insert into auth.users(id) values
 ('94000000-0000-4000-a000-000000000001'), ('94000000-0000-4000-a000-000000000002'),
 ('94000000-0000-4000-a000-000000000003'), ('94000000-0000-4000-a000-000000000004');
insert into public.staff(id, full_name, role, is_active) values
 ('94000000-0000-4000-a000-000000000001', 'Roles Staff', 'sale', true),
 ('94000000-0000-4000-a000-000000000002', 'Roles Executive', 'executive', true),
 ('94000000-0000-4000-a000-000000000003', 'Roles Staff Other', 'sale', true),
 ('94000000-0000-4000-a000-000000000004', 'Roles Staff Inactive', 'sale', false)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;

-- A case that belongs to Staff Other (their Lead and their responsibility).
insert into public.leads(id, brand, first_name, last_name, phone, owner_id, created_by, create_request_id, create_payload_hash, privacy_mode)
values ('94000000-0000-4000-a000-0000000000a1', 'BAAN_KUNAPAP', 'Roles', 'Fixture', '0000000000', '94000000-0000-4000-a000-000000000003',
  '94000000-0000-4000-a000-000000000003', gen_random_uuid(), repeat('0',64), 'synthetic');
insert into public.projects(id, code, brand, lead_id, created_by, create_request_id)
values ('94000000-0000-4000-a000-0000000000b1', 'ROLES-1', 'BAAN_KUNAPAP', '94000000-0000-4000-a000-0000000000a1', '94000000-0000-4000-a000-000000000003', gen_random_uuid());
insert into private.sales_customers(id, brand, full_name, created_by)
values ('94000000-0000-4000-a000-0000000000c1', 'BAAN_KUNAPAP', 'Roles Fixture', '94000000-0000-4000-a000-000000000003');
insert into private.sales_cases(id, code, brand, lead_id, project_id, customer_id, responsible_id, customer_snapshot, created_by)
values ('94000000-0000-4000-a000-0000000000d1', 'ROLES-1', 'BAAN_KUNAPAP', '94000000-0000-4000-a000-0000000000a1',
  '94000000-0000-4000-a000-0000000000b1', '94000000-0000-4000-a000-0000000000c1', '94000000-0000-4000-a000-000000000003',
  '{}', '94000000-0000-4000-a000-000000000003');

-- The retired role is rejected at the table.
do $$ begin
  perform pg_temp.expect_error($q$update public.staff set role = 'staff' where id = '94000000-0000-4000-a000-000000000001'$q$, '23514');
end $$;

-- Defaults: Staff holds 20 actions, on a case that is not theirs too; the five Executive-held ones (money out, voiding or ending documents, public website) stay closed; Executive holds all.
do $$ declare v_action text; v_case constant uuid := '94000000-0000-4000-a000-0000000000d1'; v_n int := 0;
begin
  for v_action in select unnest(array['case.view','case.create','case.edit','financial.view','financial.prepare','financial.confirm','receipt.issue',
    'receipt.cancel','refund.request','refund.approve','refund.pay','contract.sign','contract.amend','contract.cancel','billing.issue',
    'acceptance.record','catalog.manage','stock.view','stock.cost_view','stock.receive','stock.issue','stock.product.maintain',
    'stock.supplier.maintain','stock.project.maintain','website.manage']) loop
    v_n := v_n + 1;
    if v_action in ('refund.approve','receipt.cancel','contract.cancel','contract.amend','website.manage') then
      if pg_temp.allowed('94000000-0000-4000-a000-000000000001', v_action, v_case) then raise exception 'Staff must not hold % by default', v_action; end if;
    elsif not pg_temp.allowed('94000000-0000-4000-a000-000000000001', v_action, v_case) then
      raise exception 'Staff must hold % by default on another person''s case', v_action;
    end if;
    if not pg_temp.allowed('94000000-0000-4000-a000-000000000002', v_action, v_case) then raise exception 'Executive must hold %', v_action; end if;
  end loop;
  if v_n <> (select array_length(array(select unnest(string_to_array(regexp_replace(pg_get_constraintdef(oid), '^.*ARRAY\[|\].*$', '', 'g'), ', '))), 1)
    from pg_constraint where conname = 'sales_capabilities_action_check') then
    raise exception 'The default list must mirror the action CHECK (% actions checked)', v_n;
  end if;
  if pg_temp.allowed('94000000-0000-4000-a000-000000000004', 'case.view', v_case) then raise exception 'An inactive user holds nothing'; end if;
end $$;

-- The defaults the permissions page reads: Staff only (20 actions), without the five held by the Executive.
select pg_temp.as_user('94000000-0000-4000-a000-000000000001');
set local role authenticated;
do $$ declare v jsonb := public.sales_capability_defaults();
begin
  if v->'staff' <> '[]'::jsonb or not v ? 'sale' then raise exception 'Defaults: sale list plus an empty retired staff key for one release: %', v; end if;
  if jsonb_array_length(v->'sale') <> 20 or v->'sale' ?| array['refund.approve','receipt.cancel','contract.cancel','contract.amend','website.manage'] or not v->'sale' @> '["stock.view","catalog.manage"]' then
    raise exception 'Staff defaults wrong: %', v;
  end if;
end $$;

-- Staff acts on another person's case and on Stock and catalog work without any grant; website work needs a grant.
do $$ declare v_b jsonb := public.sales_bootstrap();
begin
  if not (v_b->>'can_catalog')::boolean or (v_b->>'can_website')::boolean or (v_b->>'can_admin')::boolean then
    raise exception 'Staff flags wrong: %', v_b - 'developments' - 'cases' - 'leads' - 'customers';
  end if;
  if not exists(select 1 from jsonb_array_elements(v_b->'cases') c where c->>'code' = 'ROLES-1') then
    raise exception 'Staff must list another person''s case';
  end if;
  perform public.sales_case_detail('94000000-0000-4000-a000-0000000000d1');
  if not (public.stock_access()->>'view')::boolean or not (public.stock_access()->>'project_maintain')::boolean then
    raise exception 'Staff must have Stock access by default';
  end if;
  perform public.stock_register_project('Roles stock site', null, gen_random_uuid());
end $$;

-- Executive-only work stays closed to Staff.
do $$ begin
  perform pg_temp.expect_error($q$select public.sales_set_capability('94000000-0000-4000-a000-000000000003', 'case.view', 'all', false, gen_random_uuid())$q$,
    '42501', 'executive_required');
  perform pg_temp.expect_error($q$select public.sales_assign_case('94000000-0000-4000-a000-0000000000d1', 1, '94000000-0000-4000-a000-000000000001', gen_random_uuid())$q$,
    '42501', 'executive_required');
  perform pg_temp.expect_error($q$select public.sales_complete_case('94000000-0000-4000-a000-0000000000d1', 1, gen_random_uuid())$q$,
    '42501', 'executive_required');
  perform pg_temp.expect_error($q$select public.sales_executive_summary(current_date, current_date)$q$, '42501', 'executive_required');
  perform pg_temp.expect_error($q$select public.stock_reverse_issue(gen_random_uuid(), 'check', gen_random_uuid())$q$, '42501', 'executive_required');
  perform pg_temp.expect_error($q$select public.staff_set_job_title('94000000-0000-4000-a000-000000000001', 'sales', gen_random_uuid())$q$,
    '42501', 'executive_required');
  -- money out and ending a contract are not Staff defaults: the permission check refuses before any case rule runs
  perform pg_temp.expect_error($q$select public.sales_close_case('94000000-0000-4000-a000-0000000000d1', 1, '0', 'x', 'x', null, gen_random_uuid())$q$,
    '42501', 'sales_permission_denied');
end $$;

-- An Executive narrows and widens one person: an off row stops a default, own scope limits to their own case, a row grants a held-back action.
select pg_temp.as_user('94000000-0000-4000-a000-000000000002');
do $$ begin
  perform public.sales_set_capability('94000000-0000-4000-a000-000000000001', 'stock.issue', 'all', false, gen_random_uuid());
  perform public.sales_set_capability('94000000-0000-4000-a000-000000000001', 'case.view', 'own', true, gen_random_uuid());
  perform public.sales_set_capability('94000000-0000-4000-a000-000000000001', 'financial.view', 'all', false, gen_random_uuid());
  perform public.sales_set_capability('94000000-0000-4000-a000-000000000001', 'refund.approve', 'all', true, gen_random_uuid());
  perform public.sales_set_capability('94000000-0000-4000-a000-000000000001', 'contract.cancel', 'all', true, gen_random_uuid());
  perform public.sales_set_capability('94000000-0000-4000-a000-000000000001', 'website.manage', 'all', true, gen_random_uuid());
end $$;
select pg_temp.as_user('94000000-0000-4000-a000-000000000001');
do $$ begin
  if (public.stock_access()->>'issue')::boolean then raise exception 'A disabled row must stop the default'; end if;
  perform pg_temp.expect_error($q$select public.sales_case_detail('94000000-0000-4000-a000-0000000000d1')$q$, '42501');
  if exists(select 1 from jsonb_array_elements(public.sales_bootstrap()->'cases') c where c->>'code' = 'ROLES-1') then
    raise exception 'An own-scope row must hide another person''s case';
  end if;
end $$;
reset role;
do $$ begin
  if not pg_temp.allowed('94000000-0000-4000-a000-000000000001', 'refund.approve') then raise exception 'A row must grant a held-back action'; end if;
  if not pg_temp.allowed('94000000-0000-4000-a000-000000000001', 'contract.cancel', '94000000-0000-4000-a000-0000000000d1') then raise exception 'A row must grant contract.cancel'; end if;
  if not pg_temp.allowed('94000000-0000-4000-a000-000000000001', 'website.manage') then raise exception 'A row must grant website.manage'; end if;
  if pg_temp.allowed('94000000-0000-4000-a000-000000000001', 'case.view', '94000000-0000-4000-a000-0000000000d1') then raise exception 'own scope row, not their case'; end if;
end $$;
set local role authenticated;

-- Job title: Executive only, one event with old and new, a label only, null clears, bad value rejected, replay safe.
select pg_temp.as_user('94000000-0000-4000-a000-000000000002');
do $$ declare v_req uuid := gen_random_uuid(); v_first jsonb;
begin
  v_first := public.staff_set_job_title('94000000-0000-4000-a000-000000000001', 'stock', v_req);
  perform set_config('roles.req', v_req::text, true);
  perform set_config('roles.first', v_first::text, true);
end $$;
reset role;
do $$ begin
  if not exists(select 1 from public.staff where id = '94000000-0000-4000-a000-000000000001' and job_title = 'stock') then raise exception 'Job title not saved'; end if;
  if not exists(select 1 from private.sales_events where action = 'staff.job_title' and actor_id = '94000000-0000-4000-a000-000000000002'
    and detail->>'job_title' = 'stock' and detail ? 'old' and detail->>'staff' = '94000000-0000-4000-a000-000000000001') then raise exception 'Event not written'; end if;
  perform set_config('roles.events', (select count(*) from private.sales_events where action = 'staff.job_title')::text, true);
end $$;
set local role authenticated;
do $$ declare v_req uuid := current_setting('roles.req')::uuid;
begin
  if public.staff_set_job_title('94000000-0000-4000-a000-000000000001', 'stock', v_req) <> current_setting('roles.first')::jsonb then
    raise exception 'Replay must return the first result';
  end if;
  perform pg_temp.expect_error(format($q$select public.staff_set_job_title('94000000-0000-4000-a000-000000000001', 'accounting', %L)$q$, v_req), '22023', 'request_conflict');
  perform pg_temp.expect_error($q$select public.staff_set_job_title('94000000-0000-4000-a000-000000000001', 'boss', gen_random_uuid())$q$, '22023', 'invalid_job_title');
  -- an inactive account can be titled before activation; an unknown id cannot
  perform public.staff_set_job_title('94000000-0000-4000-a000-000000000004', 'accounting', gen_random_uuid());
  perform pg_temp.expect_error($q$select public.staff_set_job_title(gen_random_uuid(), 'sales', gen_random_uuid())$q$, '22023', 'staff_not_found');
  perform pg_temp.expect_error($q$select public.staff_set_job_title('94000000-0000-4000-a000-000000000001', 'sales', null)$q$, '22023', 'request_id_required');
  if not exists(select 1 from jsonb_array_elements(public.sales_bootstrap()->'staff') s
    where s->>'full_name' = 'Roles Staff' and s->>'job_title' = 'stock') then raise exception 'The staff list must carry job_title'; end if;
  if public.sales_bootstrap()->'actor'->'job_title' is null then raise exception 'The actor must carry job_title'; end if;
  perform public.staff_set_job_title('94000000-0000-4000-a000-000000000001', null, gen_random_uuid());
  if (select job_title from public.staff where id = '94000000-0000-4000-a000-000000000001') is not null then raise exception 'null must clear the title'; end if;
  perform public.staff_set_job_title('94000000-0000-4000-a000-000000000001', 'marketing', gen_random_uuid());
end $$;
reset role;
do $$ declare v_title text; begin
  if (select count(*) from private.sales_events where action = 'staff.job_title') <> current_setting('roles.events')::int + 3 then
    raise exception 'Replay and refusals must write no event; each change writes one';
  end if;
  perform pg_temp.expect_error($q$update public.staff set job_title = 'boss' where id = '94000000-0000-4000-a000-000000000001'$q$, '23514');
  -- every title the screens offer (staff-labels.check.mts compares this list)
  foreach v_title in array array['sales', 'stock', 'marketing', 'accounting', 'other'] loop
    perform public.staff_set_job_title('94000000-0000-4000-a000-000000000001', v_title, gen_random_uuid());
  end loop;
  -- a label only: the title did not change what Staff can do
  if pg_temp.allowed('94000000-0000-4000-a000-000000000001', 'case.create') is not true then raise exception 'job title changed a permission'; end if;
end $$;
-- API roles cannot run the private function or the wrapper without a session.
do $$ begin
  if has_function_privilege('anon', 'public.staff_set_job_title(uuid,text,uuid)', 'EXECUTE') then raise exception 'anon can set job titles'; end if;
  if not has_function_privilege('authenticated', 'public.staff_set_job_title(uuid,text,uuid)', 'EXECUTE') then raise exception 'authenticated cannot reach the wrapper'; end if;
end $$;

-- Migration guard (step 1 of 20261208110000, run from the migration itself): it stops while a retired 'staff' role row exists and passes when none does.
-- The role CHECK is dropped inside this rolled-back transaction only, to be able to create such a row.
reset role;
alter table public.staff drop constraint staff_role_check;
update public.staff set role = 'staff' where id = '94000000-0000-4000-a000-000000000003';
do $$ begin
  perform pg_temp.expect_error((select s from supabase_migrations.schema_migrations, unnest(statements) s
    where version = '20261208110000' and s like '%retired_staff_role_rows_exist%'), 'P0001', 'retired_staff_role_rows_exist');
end $$;
update public.staff set role = 'sale' where id = '94000000-0000-4000-a000-000000000003';
do $$ begin
  if exists(select 1 from public.staff where role = 'staff') then raise exception 'Guard fixture not cleaned'; end if;
end $$;

select 'PASS: Staff default (20 actions; refund.approve, receipt.cancel, contract.cancel, contract.amend, website.manage held back), executive-only work closed, rows narrow and widen, role staff rejected, job title executive-only and a label' as result;
rollback;

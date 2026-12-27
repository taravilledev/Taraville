-- Disposable local PostgreSQL ONLY, after local-bootstrap.sql and all migrations.
-- No remote execution. All fixtures roll back.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_user <> 'postgres' then raise exception 'Run in the disposable local database as postgres'; end if;
end $$;

create function pg_temp.as_user(p_id text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_id, true)
$$;

insert into auth.users(id) values
 ('84000000-0000-4000-a000-000000000001'),
 ('84000000-0000-4000-a000-000000000002');
insert into public.staff(id, full_name, role, is_active) values
 ('84000000-0000-4000-a000-000000000001', 'Local retention Sale', 'sale', true),
 ('84000000-0000-4000-a000-000000000002', 'Local retention Executive', 'executive', true)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;

set local role authenticated;
select pg_temp.as_user('84000000-0000-4000-a000-000000000001');
do $$
declare v_lead public.leads; v_n int;
begin
  -- 1 BK with an active Project, 2 Taraville closed bought_with_us, 3 BK plain, 4 Taraville closed not_interested
  for v_n in 1..4 loop
    select * into v_lead from public.walkin_create_lead_with_privacy(
      ('85000000-0000-4000-a000-00000000000' || v_n)::uuid,
      case when v_n in (2, 4) then 'TARAVILLE' else 'BAAN_KUNAPAP' end,
      '{"first_name":"Local retention fixture","phone":"0000000000"}', '{}',
      '84000000-0000-4000-a000-000000000001', 'walkin-live-2026-10-30.1', true, true, false);
    perform set_config('walkin.test.l' || v_n, v_lead.id::text, true);
  end loop;
  perform public.walkin_open_project(current_setting('walkin.test.l1')::uuid, 1, '86000000-0000-4000-a000-000000000001');
  perform public.walkin_close_lead(current_setting('walkin.test.l2')::uuid, 1, '86000000-0000-4000-a000-000000000002', 'bought_with_us');
  perform public.walkin_close_lead(current_setting('walkin.test.l4')::uuid, 1, '86000000-0000-4000-a000-000000000004', 'not_interested');
end $$;

reset role;
update public.leads set last_contact_at = '2024-01-10 03:00:00+00'
  where id in (select current_setting('walkin.test.l' || n)::uuid from generate_series(1, 4) n);

-- ADR 0077: sales activity extends the review. Fixtures as postgres (same pattern as sales-handover-close.check.sql).
-- 5 Taraville, cancelled quotation a month ago -> not due. 6 Taraville, voided payment a month ago plus a kept payment
-- on 2024-06-01 -> due from the kept payment. 7 BK, empty last_contact_at, created 2024-03-01 -> due from created_at.
create function pg_temp.mk_case(p_lead uuid) returns uuid language plpgsql as $$
declare
  v_exec constant uuid := '84000000-0000-4000-a000-000000000002';
  v_customer uuid := gen_random_uuid(); v_case uuid := gen_random_uuid(); v_development uuid := gen_random_uuid(); v_unit uuid := gen_random_uuid();
begin
  insert into private.sales_customers(id, brand, full_name, created_by) values (v_customer, 'TARAVILLE', 'Retention fixture', v_exec);
  insert into private.sales_developments(id, name, created_by) values (v_development, 'Retention fixture ' || v_case, v_exec);
  insert into private.sales_units(id, development_id, code, created_by) values (v_unit, v_development, 'RET-' || v_case, v_exec);
  insert into private.sales_cases(id, code, brand, lead_id, unit_id, customer_id, responsible_id, status, customer_snapshot, created_by)
  values (v_case, 'RET-' || v_case, 'TARAVILLE', p_lead, v_unit, v_customer, v_exec, 'reserved', '{}', v_exec);
  return v_case;
end $$;
create function pg_temp.mk_payment(p_case uuid, p_at timestamptz, p_voided boolean) returns void language plpgsql as $$
declare v_exec constant uuid := '84000000-0000-4000-a000-000000000002'; v_request uuid := gen_random_uuid();
begin
  insert into private.sales_payment_requests(id, case_id, kind, amount_cents, method, paid_date, payer_name, description, created_by)
  values (v_request, p_case, 'unallocated', 100, 'cash', p_at::date, 'Fixture', 'Fixture', v_exec);
  insert into private.sales_payments(case_id, request_id, kind, amount_cents, method, paid_date, payer_name, description,
    confirmed_by, confirmed_at, voided_at, voided_by, void_reason)
  values (p_case, v_request, 'unallocated', 100, 'cash', p_at::date, 'Fixture', 'Fixture', v_exec, p_at,
    case when p_voided then p_at end, case when p_voided then v_exec end, case when p_voided then 'Fixture void' end);
end $$;

set local role authenticated;
select pg_temp.as_user('84000000-0000-4000-a000-000000000001');
do $$
declare v_lead public.leads; v_n int;
begin
  for v_n in 5..7 loop
    select * into v_lead from public.walkin_create_lead_with_privacy(
      ('85000000-0000-4000-a000-00000000000' || v_n)::uuid,
      case when v_n = 7 then 'BAAN_KUNAPAP' else 'TARAVILLE' end,
      '{"first_name":"Local retention fixture","phone":"0000000000"}', '{}',
      '84000000-0000-4000-a000-000000000001', 'walkin-live-2026-10-30.1', true, true, false);
    perform set_config('walkin.test.l' || v_n, v_lead.id::text, true);
  end loop;
end $$;
reset role;
update public.leads set last_contact_at = '2024-01-10 03:00:00+00'
  where id in (select current_setting('walkin.test.l' || n)::uuid from generate_series(5, 6) n);
update public.leads set last_contact_at = null, created_at = '2024-03-01 03:00:00+00' where id = current_setting('walkin.test.l7')::uuid;
do $$
declare v_case uuid; v_exec constant uuid := '84000000-0000-4000-a000-000000000002';
begin
  v_case := pg_temp.mk_case(current_setting('walkin.test.l5')::uuid);
  insert into private.sales_documents(case_id, kind, state, revision, payload, customer_snapshot, issuer_snapshot, created_by,
    finalized_at, finalized_by, cancelled_at, cancelled_by, cancel_reason)
  values (v_case, 'quotation', 'cancelled', 1, '{}', '{}', '{}', v_exec,
    now() - interval '1 month', v_exec, now() - interval '20 days', v_exec, 'Fixture superseded');
  v_case := pg_temp.mk_case(current_setting('walkin.test.l6')::uuid);
  perform pg_temp.mk_payment(v_case, '2024-06-01 03:00:00+00', false);
  perform pg_temp.mk_payment(v_case, now() - interval '1 month', true);
end $$;

set local role authenticated;
select pg_temp.as_user('84000000-0000-4000-a000-000000000001');
do $$ begin
  if exists (select 1 from public.walkin_retention_due) then raise exception 'Sale must not see the due-review list'; end if;
  if exists (select 1 from private.walkin_lead_last_activity(current_setting('walkin.test.l6')::uuid)) then
    raise exception 'Sale must not read lead activity through the definer function';
  end if;
end $$;

select pg_temp.as_user('84000000-0000-4000-a000-000000000002');
do $$
declare v_row public.walkin_retention_due;
begin
  -- l1's Project was opened today, so it left the review (ADR 0077).
  if exists (select 1 from public.walkin_retention_due where id = current_setting('walkin.test.l1')::uuid) then
    raise exception 'A Project opened today must extend the review';
  end if;
  if exists (select 1 from public.walkin_retention_due where id = current_setting('walkin.test.l5')::uuid) then
    raise exception 'A cancelled quotation issued a month ago must extend the review';
  end if;
  select * into v_row from public.walkin_retention_due where id = current_setting('walkin.test.l6')::uuid;
  if v_row.id is null or v_row.last_activity_kind <> 'payment' or v_row.last_activity_at <> '2024-06-01 03:00:00+00'
    or v_row.review_due_at <> '2025-06-01 03:00:00+00' then
    raise exception 'A voided payment must not extend the review; the kept one must, got % % %', v_row.last_activity_kind, v_row.last_activity_at, v_row.review_due_at;
  end if;
  select * into v_row from public.walkin_retention_due where id = current_setting('walkin.test.l7')::uuid;
  if v_row.id is null or v_row.review_due_at <> '2025-03-01 03:00:00+00' or v_row.last_activity_at is not null then
    raise exception 'Empty last_contact_at must fall back to created_at, got %', v_row.review_due_at;
  end if;
  select * into v_row from public.walkin_retention_due where id = current_setting('walkin.test.l2')::uuid;
  if v_row.has_active_project or v_row.closed_reason <> 'bought_with_us' or v_row.last_activity_at is not null then
    raise exception 'bought_with_us lead must carry its reason';
  end if;
  select * into v_row from public.walkin_retention_due where id = current_setting('walkin.test.l3')::uuid;
  if v_row.has_active_project or v_row.closed_reason is not null then raise exception 'Plain lead must have no label'; end if;
  select * into v_row from public.walkin_retention_due where id = current_setting('walkin.test.l4')::uuid;
  if v_row.has_active_project or v_row.closed_reason <> 'not_interested' then raise exception 'Other close reasons are exposed but get no UI label'; end if;
end $$;

-- A Project opened over 12 months ago no longer holds the lead back; the label still shows it is active.
reset role;
update public.projects set created_at = '2024-01-10 03:00:00+00' where lead_id = current_setting('walkin.test.l1')::uuid;
set local role authenticated;
select pg_temp.as_user('84000000-0000-4000-a000-000000000002');
do $$
declare v_row public.walkin_retention_due;
begin
  select * into v_row from public.walkin_retention_due where id = current_setting('walkin.test.l1')::uuid;
  if v_row.id is null or not v_row.has_active_project or v_row.closed_reason is not null or v_row.last_activity_kind <> 'project' then
    raise exception 'Lead with an old active Project must be due and labelled';
  end if;
end $$;

-- ADR 0100: completing the sale swaps the label from an active Project to a purchase; the Lead stays in the review.
reset role;
do $$
declare v_exec constant uuid := '84000000-0000-4000-a000-000000000002'; v_customer uuid := gen_random_uuid();
begin
  insert into private.sales_customers(id, brand, full_name, created_by) values (v_customer, 'BAAN_KUNAPAP', 'Retention fixture', v_exec);
  insert into private.sales_cases(code, brand, lead_id, project_id, customer_id, responsible_id, status, customer_snapshot, created_by)
  select 'RET-BKP-' || p.id, 'BAAN_KUNAPAP', p.lead_id, p.id, v_customer, v_exec, 'completed', '{}', v_exec
  from public.projects p where p.lead_id = current_setting('walkin.test.l1')::uuid;
end $$;
set local role authenticated;
select pg_temp.as_user('84000000-0000-4000-a000-000000000002');
do $$
declare v_row public.walkin_retention_due;
begin
  select * into v_row from public.walkin_retention_due where id = current_setting('walkin.test.l1')::uuid;
  if v_row.id is null or v_row.has_active_project or not v_row.has_completed_sale or v_row.review_due_at <> '2025-01-10 03:00:00+00' then
    raise exception 'A completed Project must stay due on the same date, labelled as a purchase';
  end if;
  select * into v_row from public.walkin_retention_due where id = current_setting('walkin.test.l6')::uuid;
  if v_row.has_completed_sale then raise exception 'A reserved sale is not a purchase yet'; end if;
end $$;
select 'PASS: retention review counts from the latest Project, quotation or kept payment, falls back to created_at, Executive only' as result;
rollback;
-- SQL checks do not prove production grant/configuration state.

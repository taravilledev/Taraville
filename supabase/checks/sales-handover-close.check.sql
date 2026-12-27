-- Disposable local PostgreSQL after all migrations. Run ONLY inside a transaction that is rolled back:
--   psql "$DB" -X -v ON_ERROR_STOP=1 -c begin -f supabase/checks/sales-handover-close.check.sql -c rollback
-- ADR 0076, 0097 and 0100: sales_record_handover (transfer/handover dates) and sales_complete_case (executive closes a paid-up project of either brand after its handover); the Lead of a completed project can then be closed.
do $$ begin
  if current_user <> 'postgres' then raise exception 'Run in the disposable local database as postgres'; end if;
end $$;

create function pg_temp.expect_error(p_sql text, p_state text, p_message text) returns void language plpgsql as $$
declare v_state text; v_message text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
    if v_state <> p_state or v_message <> p_message then
      raise exception 'Unexpected failure [%] %, wanted [%] % for %', v_state, v_message, p_state, p_message, p_sql;
    end if;
    return;
  end;
  raise exception 'Expected failure [%] % but it succeeded: %', p_state, p_message, p_sql;
end $$;
create function pg_temp.as_user(p_id uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', p_id::text, true) $$;

-- One case with a signed contract and one instalment. Settled = zero balance on an issued invoice; otherwise 100 outstanding.
create function pg_temp.mk_case(p_code text, p_brand text, p_status text, p_settled boolean) returns uuid language plpgsql as $$
declare
  v_exec constant uuid := '93000000-0000-4000-a000-000000000001';
  v_lead uuid := gen_random_uuid(); v_customer uuid := gen_random_uuid(); v_case uuid := gen_random_uuid();
  v_unit uuid; v_project uuid; v_contract uuid := gen_random_uuid(); v_invoice uuid := gen_random_uuid(); v_instalment uuid := gen_random_uuid();
  v_development uuid;
begin
  insert into public.leads(id, brand, first_name, last_name, phone, owner_id, created_by, create_request_id, create_payload_hash, privacy_mode)
  values (v_lead, p_brand, 'Fixture', p_code, '0000000000', v_exec, v_exec, gen_random_uuid(), repeat('0',64), 'synthetic');
  insert into private.sales_customers(id, brand, full_name, created_by) values (v_customer, p_brand, 'Fixture ' || p_code, v_exec);
  if p_brand = 'TARAVILLE' then
    v_development := gen_random_uuid(); v_unit := gen_random_uuid();
    insert into private.sales_developments(id, name, created_by) values (v_development, 'Fixture development ' || p_code, v_exec);
    insert into private.sales_units(id, development_id, code, is_finished, created_by) values (v_unit, v_development, 'Fixture plot ' || p_code, true, v_exec);
  else
    v_project := gen_random_uuid();
    insert into public.projects(id, code, brand, lead_id, created_by, create_request_id) values (v_project, 'FIX-' || p_code, p_brand, v_lead, v_exec, gen_random_uuid());
  end if;
  insert into private.sales_cases(id, code, brand, lead_id, project_id, unit_id, customer_id, responsible_id, status, customer_snapshot, created_by)
  values (v_case, p_code, p_brand, v_lead, v_project, v_unit, v_customer, v_exec, p_status, jsonb_build_object('full_name', 'Fixture ' || p_code), v_exec);
  if p_status in ('contracted', 'completed') then
    insert into private.sales_documents(id, case_id, kind, state, revision, payload, customer_snapshot, issuer_snapshot, created_by)
    values (v_contract, v_case, 'contract', 'signed', 1, '{}', '{}', '{}', v_exec);
    insert into private.sales_instalments(id, case_id, contract_id, position, label, gross_cents, credit_cents, needs_acceptance)
    values (v_instalment, v_case, v_contract, 1, 'งวด 1', case when p_settled then 0 else 100 end, 0, false);
    insert into private.sales_documents(id, case_id, kind, number, state, revision, payload, customer_snapshot, issuer_snapshot, created_by)
    values (v_invoice, v_case, 'invoice', 'FIX-INV-' || p_code, 'issued', 1, '{}', '{}', '{}', v_exec);
    insert into private.sales_invoices(case_id, document_id, instalment_id, gross_cents, credit_cents, due_date)
    values (v_case, v_invoice, v_instalment, case when p_settled then 0 else 100 end, 0, current_date);
  end if;
  return v_case;
end $$;

insert into auth.users(id) values
 ('93000000-0000-4000-a000-000000000001'), ('93000000-0000-4000-a000-000000000002'),
 ('93000000-0000-4000-a000-000000000003'), ('93000000-0000-4000-a000-000000000004');
insert into public.staff(id, full_name, role, is_active) values
 ('93000000-0000-4000-a000-000000000001', 'Handover Executive', 'executive', true),
 ('93000000-0000-4000-a000-000000000002', 'Handover Signer', 'sale', true),
 ('93000000-0000-4000-a000-000000000003', 'Handover Viewer', 'sale', true),
 ('93000000-0000-4000-a000-000000000004', 'Handover Nobody', 'sale', true)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
-- ADR 0080: Staff (stored 'sale') holds every default grant, so these fixtures start with every action switched off.
insert into private.sales_capabilities(staff_id, action, enabled, scope, changed_by)
select s.id, a, false, 'all', s.id from public.staff s cross join unnest(array['case.view','case.create','case.edit','financial.view','financial.prepare','financial.confirm','receipt.issue','receipt.cancel','refund.request','refund.approve','refund.pay','contract.sign','contract.amend','contract.cancel','billing.issue','acceptance.record','catalog.manage','stock.view','stock.cost_view','stock.receive','stock.issue','stock.product.maintain','stock.supplier.maintain','stock.project.maintain','website.manage']) a
where s.role = 'sale' and s.id::text like '93000000-%'
on conflict (staff_id, action) do update set enabled = false, scope = 'all';
-- Signer: contract.sign + financial.view on every case. Viewer: financial.view only. Nobody: nothing.
insert into private.sales_capabilities(staff_id, action, enabled, scope, changed_by) values
 ('93000000-0000-4000-a000-000000000002', 'contract.sign', true, 'all', '93000000-0000-4000-a000-000000000001'),
 ('93000000-0000-4000-a000-000000000002', 'financial.view', true, 'all', '93000000-0000-4000-a000-000000000001'),
 ('93000000-0000-4000-a000-000000000003', 'financial.view', true, 'all', '93000000-0000-4000-a000-000000000001')
on conflict (staff_id, action) do update set enabled = excluded.enabled, scope = excluded.scope, changed_by = excluded.changed_by;

create temp table fx(name text primary key, id uuid);
insert into fx select 'tv_paid', pg_temp.mk_case('HC-TV-PAID', 'TARAVILLE', 'contracted', true);
insert into fx select 'tv_paid_nodate', pg_temp.mk_case('HC-TV-NODATE', 'TARAVILLE', 'contracted', true);
insert into fx select 'tv_unpaid', pg_temp.mk_case('HC-TV-UNPAID', 'TARAVILLE', 'contracted', false);
insert into fx select 'tv_draft', pg_temp.mk_case('HC-TV-DRAFT', 'TARAVILLE', 'draft', false);
insert into fx select 'bkp_paid', pg_temp.mk_case('HC-BKP-PAID', 'BAAN_KUNAPAP', 'contracted', true);
insert into fx select 'bkp_unpaid', pg_temp.mk_case('HC-BKP-UNPAID', 'BAAN_KUNAPAP', 'contracted', false);
insert into fx select 'bkp_draft', pg_temp.mk_case('HC-BKP-DRAFT', 'BAAN_KUNAPAP', 'draft', false);
create function pg_temp.cid(p_name text) returns uuid language sql as $$ select id from fx where name = p_name $$;
create function pg_temp.ver(p_name text) returns bigint language sql as $$ select version from private.sales_cases where id = pg_temp.cid(p_name) $$;
create function pg_temp.call_handover(p_name text, p_transfer text, p_handover text, p_request uuid default gen_random_uuid(), p_version bigint default null)
returns jsonb language sql as $$
  select public.sales_record_handover(pg_temp.cid(p_name), coalesce(p_version, pg_temp.ver(p_name)), p_transfer::date, p_handover::date, p_request)
$$;
create function pg_temp.call_complete(p_name text, p_request uuid default gen_random_uuid(), p_version bigint default null)
returns jsonb language sql as $$
  select public.sales_complete_case(pg_temp.cid(p_name), coalesce(p_version, pg_temp.ver(p_name)), p_request)
$$;
create function pg_temp.call_close_lead(p_lead uuid, p_reason text) returns public.leads language sql as $$
  select public.walkin_close_lead(p_lead, (select version from public.leads where id = p_lead), gen_random_uuid(), p_reason,
    case when p_reason = 'other' then 'Fixture' end)
$$;

do $$
declare
  v_exec constant uuid := '93000000-0000-4000-a000-000000000001'; v_signer constant uuid := '93000000-0000-4000-a000-000000000002';
  v_viewer constant uuid := '93000000-0000-4000-a000-000000000003'; v_nobody constant uuid := '93000000-0000-4000-a000-000000000004';
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_request uuid := gen_random_uuid(); v_first jsonb; v_second jsonb; v_row private.sales_cases; v_events integer; v_detail jsonb; v_facts jsonb;
  v_lead uuid; v_second_project uuid;
begin
  -- fixtures behave as intended
  perform pg_temp.as_user(v_exec);
  assert (private.sales_agreement_detail(pg_temp.cid('tv_paid'))->>'is_settled')::boolean, 'tv_paid must be settled';
  assert not (private.sales_agreement_detail(pg_temp.cid('tv_unpaid'))->>'is_settled')::boolean, 'tv_unpaid must not be settled';

  -- grants: authenticated may call both wrappers, anon may not
  assert has_function_privilege('authenticated', 'public.sales_record_handover(uuid,bigint,date,date,uuid)', 'execute');
  assert has_function_privilege('authenticated', 'public.sales_complete_case(uuid,bigint,uuid)', 'execute');
  assert not has_function_privilege('anon', 'public.sales_record_handover(uuid,bigint,date,date,uuid)', 'execute');
  assert not has_function_privilege('anon', 'public.sales_complete_case(uuid,bigint,uuid)', 'execute');

  -- record: who may
  perform pg_temp.as_user(v_viewer);
  perform pg_temp.expect_error(format('select pg_temp.call_handover(%L, %L, %L)', 'tv_paid', v_today, v_today), '42501', 'sales_permission_denied');
  perform pg_temp.as_user(v_nobody);
  perform pg_temp.expect_error(format('select pg_temp.call_handover(%L, %L, %L)', 'tv_paid', v_today, v_today), '42501', 'sales_permission_denied');

  -- record: refusals (signer holds contract.sign)
  perform pg_temp.as_user(v_signer);
  perform pg_temp.expect_error(format('select pg_temp.call_handover(%L, %L, %L)', 'tv_paid', v_today + 1, v_today), '22023', 'invalid_handover_date');
  perform pg_temp.expect_error(format('select pg_temp.call_handover(%L, %L, %L)', 'tv_paid', v_today, v_today + 1), '22023', 'invalid_handover_date');
  perform pg_temp.expect_error('select pg_temp.call_handover(''tv_paid'', null, null)', '22023', 'invalid_handover_date');
  perform pg_temp.expect_error(format('select pg_temp.call_handover(%L, %L, %L)', 'bkp_draft', null, v_today), '22023', 'handover_unavailable');
  perform pg_temp.expect_error(format('select pg_temp.call_handover(%L, %L, %L)', 'tv_draft', v_today, v_today), '22023', 'handover_unavailable');
  perform pg_temp.expect_error(format('select pg_temp.call_handover(%L, %L, %L, gen_random_uuid(), 999)', 'tv_paid', v_today, v_today), 'PT409', 'stale_case');
  perform pg_temp.expect_error(format('select pg_temp.call_handover(%L, %L, %L, null)', 'tv_paid', v_today, v_today), '22023', 'request_id_required');
  assert (select transfer_date is null and handover_date is null from private.sales_cases where id = pg_temp.cid('tv_paid')), 'refusals changed nothing';

  -- record: success writes both dates, bumps the version, logs old and new
  v_first := pg_temp.call_handover('tv_paid', (v_today - 2)::text, (v_today - 1)::text, v_request);
  select * into v_row from private.sales_cases where id = pg_temp.cid('tv_paid');
  assert v_row.transfer_date = v_today - 2 and v_row.handover_date = v_today - 1, 'dates saved';
  assert v_row.version = 2 and (v_first->>'version')::bigint = 2, 'version bumped';
  assert exists(select 1 from private.sales_events where case_id = v_row.id and action = 'case.handover' and actor_id = v_signer
    and detail->'old' = '{"transfer_date":null,"handover_date":null}'::jsonb
    and detail->'new' = jsonb_build_object('transfer_date', v_today - 2, 'handover_date', v_today - 1)), 'event keeps old and new';
  -- today is allowed, and replay is safe
  select count(*) into v_events from private.sales_events where case_id = v_row.id and action = 'case.handover';
  v_second := pg_temp.call_handover('tv_paid', (v_today - 2)::text, (v_today - 1)::text, v_request, 1);
  assert v_second = v_first, 'replay returns the first result';
  assert (select count(*) from private.sales_events where case_id = v_row.id and action = 'case.handover') = v_events and pg_temp.ver('tv_paid') = 2, 'replay writes nothing';
  perform pg_temp.expect_error(format('select pg_temp.call_handover(%L, %L, %L, %L)', 'tv_paid', v_today, v_today, v_request), '22023', 'request_conflict');

  -- record: edit one date alone (the other is cleared), then both again; today is allowed
  perform pg_temp.call_handover('tv_paid', null, v_today::text);
  select * into v_row from private.sales_cases where id = pg_temp.cid('tv_paid');
  assert v_row.transfer_date is null and v_row.handover_date = v_today and v_row.version = 3, 'one date alone';
  -- an executive may record too
  perform pg_temp.as_user(v_exec);
  perform pg_temp.call_handover('tv_paid', (v_today - 3)::text, v_today::text);
  assert (select transfer_date = v_today - 3 from private.sales_cases where id = pg_temp.cid('tv_paid')), 'executive edit';

  -- complete: refusals
  perform pg_temp.as_user(v_signer);
  perform pg_temp.expect_error(format('select pg_temp.call_complete(%L)', 'tv_paid'), '42501', 'executive_required');
  perform pg_temp.as_user(v_exec);
  perform pg_temp.expect_error(format('select pg_temp.call_complete(%L)', 'tv_unpaid'), '22023', 'case_not_completable');
  perform pg_temp.expect_error(format('select pg_temp.call_complete(%L)', 'tv_paid_nodate'), '22023', 'case_not_completable');
  perform pg_temp.expect_error(format('select pg_temp.call_complete(%L)', 'tv_draft'), '22023', 'case_not_completable');
  perform pg_temp.expect_error(format('select pg_temp.call_complete(%L)', 'bkp_unpaid'), '22023', 'case_not_completable');
  perform pg_temp.expect_error(format('select pg_temp.call_complete(%L, gen_random_uuid(), 999)', 'tv_paid'), 'PT409', 'stale_case');
  perform pg_temp.expect_error(format('select pg_temp.call_complete(%L, null)', 'tv_paid'), '22023', 'request_id_required');
  assert (select status from private.sales_cases where id = pg_temp.cid('tv_paid')) = 'contracted', 'refusals changed nothing';

  -- the detail and the list facts tell the page who may close and whether the handover is recorded
  v_detail := public.sales_case_detail(pg_temp.cid('tv_paid'));
  assert (v_detail->>'can_complete')::boolean and v_detail->>'handover_date' = v_today::text and v_detail->>'transfer_date' = (v_today - 3)::text, 'detail for executive';
  v_facts := private.sales_case_facts(pg_temp.cid('tv_paid'));
  assert (v_facts->'input'->>'hasHandover')::boolean and (v_facts->'input'->>'canComplete')::boolean, 'facts for executive';
  assert not (private.sales_case_facts(pg_temp.cid('tv_paid_nodate'))->'input'->>'hasHandover')::boolean, 'no date no handover';
  perform pg_temp.as_user(v_signer);
  assert not (public.sales_case_detail(pg_temp.cid('tv_paid'))->>'can_complete')::boolean, 'detail for signer';
  assert not (private.sales_case_facts(pg_temp.cid('tv_paid'))->'input'->>'canComplete')::boolean, 'facts for signer';

  -- complete: Taraville with a handover date, replay safe, then locked
  perform pg_temp.as_user(v_exec);
  v_request := gen_random_uuid();
  v_first := pg_temp.call_complete('tv_paid', v_request);
  select * into v_row from private.sales_cases where id = pg_temp.cid('tv_paid');
  assert v_row.status = 'completed' and v_row.version = (v_first->>'version')::bigint, 'completed';
  assert exists(select 1 from private.sales_events where case_id = v_row.id and action = 'case.complete' and actor_id = v_exec), 'complete event';
  v_second := pg_temp.call_complete('tv_paid', v_request, v_row.version - 1);
  assert v_second = v_first and (select count(*) from private.sales_events where case_id = v_row.id and action = 'case.complete') = 1, 'replay safe';
  perform pg_temp.expect_error(format('select pg_temp.call_complete(%L)', 'tv_paid'), '22023', 'case_not_completable');
  perform pg_temp.as_user(v_signer);
  perform pg_temp.expect_error(format('select pg_temp.call_handover(%L, %L, %L)', 'tv_paid', v_today, v_today), '22023', 'handover_unavailable');
  assert (select handover_date = v_today from private.sales_cases where id = pg_temp.cid('tv_paid')), 'dates frozen once completed';

  -- BKP (ADR 0097): one date, never a land-office transfer, and only once every stage that needs it is accepted
  perform pg_temp.expect_error(format('select pg_temp.call_handover(%L, %L, %L)', 'bkp_unpaid', v_today, v_today), '22023', 'invalid_handover_date');
  perform pg_temp.expect_error('select pg_temp.call_handover(''bkp_unpaid'', null, null)', '22023', 'invalid_handover_date');
  perform pg_temp.expect_error(format('select pg_temp.call_handover(%L, null, %L)', 'bkp_unpaid', v_today + 1), '22023', 'invalid_handover_date');
  update private.sales_instalments set needs_acceptance = true where case_id = pg_temp.cid('bkp_unpaid');
  perform pg_temp.expect_error(format('select pg_temp.call_handover(%L, null, %L)', 'bkp_unpaid', v_today), '22023', 'work_not_accepted');
  update private.sales_instalments set needs_acceptance = false where case_id = pg_temp.cid('bkp_unpaid');
  perform pg_temp.call_handover('bkp_unpaid', null, v_today::text);
  assert (select handover_date = v_today and transfer_date is null and status = 'contracted' from private.sales_cases where id = pg_temp.cid('bkp_unpaid')), 'BKP handed over with money still owed';
  perform pg_temp.as_user(v_exec);
  perform pg_temp.expect_error(format('select pg_temp.call_complete(%L)', 'bkp_unpaid'), '22023', 'case_not_completable');

  -- complete: BKP needs its handover date too
  perform pg_temp.expect_error(format('select pg_temp.call_complete(%L)', 'bkp_paid'), '22023', 'case_not_completable');
  perform pg_temp.call_handover('bkp_paid', null, (v_today - 1)::text);
  assert (private.sales_case_facts(pg_temp.cid('bkp_paid'))->'input'->>'hasHandover')::boolean, 'BKP handover reaches the lists';
  select lead_id into v_lead from private.sales_cases where id = pg_temp.cid('bkp_paid');
  perform pg_temp.expect_error(format('select pg_temp.call_close_lead(%L, %L)', v_lead, 'other'), '22023', 'invalid_lead_state');
  perform pg_temp.expect_error(format('select pg_temp.call_close_lead(%L, %L)', v_lead, 'bought_with_us'), '22023', 'invalid_close_reason');
  perform pg_temp.call_complete('bkp_paid');
  assert (select status from private.sales_cases where id = pg_temp.cid('bkp_paid')) = 'completed', 'BKP completed after its handover';

  -- ADR 0100: the Lead closes once nothing is running; the Project row stays active because Stock still records costs on it
  assert (select status from public.projects where lead_id = v_lead) = 'active', 'completion leaves the Project open for Stock';
  assert (select stage from public.walkin_leads_staged where id = v_lead) = 'project_opened', 'completed but not closed still shows its Project';
  v_second_project := (public.walkin_open_project(v_lead, (select version from public.leads where id = v_lead), gen_random_uuid())).id;
  perform pg_temp.expect_error(format('select pg_temp.call_close_lead(%L, %L)', v_lead, 'bought_with_us'), '22023', 'invalid_lead_state');
  perform public.walkin_cancel_project(v_second_project, 1, gen_random_uuid(), 'Fixture cancel');
  perform pg_temp.call_close_lead(v_lead, 'bought_with_us');
  assert (select closed_reason from public.leads where id = v_lead) = 'bought_with_us', 'Lead closed as a purchase';
  assert (select stage from public.walkin_leads_staged where id = v_lead) = 'closed', 'closed outranks the completed Project';

  -- the DB refuses a land-office transfer on a BKP case
  perform pg_temp.expect_error(format('update private.sales_cases set transfer_date = current_date where id = %L', pg_temp.cid('bkp_unpaid')), '23514',
    'new row for relation "sales_cases" violates check constraint "sales_cases_handover_brand"');
  raise notice 'sales-handover-close PASS';
end $$;

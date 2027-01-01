-- Disposable local PostgreSQL after all migrations. Run ONLY inside a transaction that is rolled back:
--   psql "$DB" -X -v ON_ERROR_STOP=1 -c begin -f supabase/checks/company-report.check.sql -c rollback
-- ADR 0098: one definition of an unpaid bill, the receipts of a period with their bills, and the numbers of one period.
-- The dated rows sit in March 2019, before the business used the system, so no other row can change the counts.
do $$ begin
  if current_user <> 'postgres' then raise exception 'Run in the disposable local database as postgres'; end if;
end $$;
create function pg_temp.as_user(p_id uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', p_id::text, true) $$;
create function pg_temp.expect_error(p_sql text, p_message text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlerrm <> p_message then raise exception 'Unexpected failure %, wanted % for %', sqlerrm, p_message, p_sql; end if;
    return;
  end;
  raise exception 'Expected failure % but it succeeded: %', p_message, p_sql;
end $$;

insert into auth.users(id) values ('96000000-0000-4000-a000-000000000001'), ('96000000-0000-4000-a000-000000000002');
insert into public.staff(id, full_name, role, is_active) values
 ('96000000-0000-4000-a000-000000000001', 'Report Executive', 'executive', true), ('96000000-0000-4000-a000-000000000002', 'Report Sale', 'sale', true)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;

create function pg_temp.mk_case(p_code text, p_brand text, p_status text) returns uuid language plpgsql as $$
declare v_by constant uuid := '96000000-0000-4000-a000-000000000001'; v_lead uuid := gen_random_uuid(); v_customer uuid := gen_random_uuid(); v_case uuid := gen_random_uuid();
  v_unit uuid; v_project uuid; v_development uuid := gen_random_uuid();
begin
  insert into public.leads(id, brand, first_name, last_name, phone, owner_id, created_by, create_request_id, create_payload_hash, privacy_mode)
  values (v_lead, p_brand, 'Fixture', p_code, '0000000000', v_by, v_by, gen_random_uuid(), repeat('0',64), 'synthetic');
  insert into private.sales_customers(id, brand, full_name, created_by) values (v_customer, p_brand, 'Fixture ' || p_code, v_by);
  if p_brand = 'TARAVILLE' then
    v_unit := gen_random_uuid();
    insert into private.sales_developments(id, name, created_by) values (v_development, 'Fixture development ' || p_code, v_by);
    insert into private.sales_units(id, development_id, code, is_finished, created_by) values (v_unit, v_development, 'Fixture plot ' || p_code, true, v_by);
  else
    v_project := gen_random_uuid();
    insert into public.projects(id, code, brand, lead_id, created_by, create_request_id) values (v_project, 'FIX-' || p_code, p_brand, v_lead, v_by, gen_random_uuid());
  end if;
  insert into private.sales_cases(id, code, brand, lead_id, project_id, unit_id, customer_id, responsible_id, status, customer_snapshot, created_by, created_at)
  values (v_case, p_code, p_brand, v_lead, v_project, v_unit, v_customer, v_by, p_status, jsonb_build_object('full_name', 'Fixture ' || p_code), v_by, '2019-03-02 10:00+07');
  return v_case;
end $$;
create function pg_temp.mk_doc(p_case uuid, p_kind text, p_state text, p_number text, p_payload jsonb, p_date date) returns uuid language sql as $$
  insert into private.sales_documents(case_id, kind, number, state, revision, payload, customer_snapshot, issuer_snapshot, created_by, document_date, finalized_at, cancelled_by, cancelled_at, cancel_reason)
  select p_case, p_kind, p_number, p_state, (select count(*) + 1 from private.sales_documents where case_id = p_case and kind = p_kind), p_payload, '{}', '{}', x.by_id, p_date, (p_date + time '12:00') at time zone 'Asia/Bangkok',
    case when p_state = 'cancelled' then x.by_id end, case when p_state = 'cancelled' then now() end, case when p_state = 'cancelled' then 'Fixture' end
  from (select '96000000-0000-4000-a000-000000000001'::uuid by_id) x returning id $$;
-- One bill paper over one or more instalments.
create function pg_temp.mk_bill(p_case uuid, p_contract uuid, p_number text, p_due date, p_point text, p_amounts bigint[]) returns uuid[] language plpgsql as $$
declare v_doc uuid; v_ids uuid[] := '{}'; v_row uuid; v_invoice uuid; i int; v_base int;
begin
  select coalesce(max(position), 0) into v_base from private.sales_instalments where case_id = p_case;
  v_doc := pg_temp.mk_doc(p_case, 'invoice', 'issued', p_number, jsonb_strip_nulls(jsonb_build_object('point', p_point, 'net_cents', (select sum(a) from unnest(p_amounts) a)::text)), '2019-03-04');
  for i in 1..array_length(p_amounts, 1) loop
    insert into private.sales_instalments(case_id, contract_id, position, label, gross_cents, credit_cents, needs_acceptance)
    values (p_case, p_contract, v_base + i, 'งวด ' || (v_base + i), p_amounts[i], 0, false) returning id into v_row;
    insert into private.sales_invoices(case_id, document_id, instalment_id, gross_cents, credit_cents, due_date) values (p_case, v_doc, v_row, p_amounts[i], 0, p_due) returning id into v_invoice;
    v_ids := v_ids || v_invoice;
  end loop;
  return v_ids;
end $$;
-- Money received with its receipt. A voided payment keeps a receipt that is no longer in use.
create function pg_temp.mk_receipt(p_case uuid, p_number text, p_cents bigint, p_day date, p_invoice uuid, p_is_void boolean) returns uuid language plpgsql as $$
declare v_by constant uuid := '96000000-0000-4000-a000-000000000001'; v_request uuid; v_payment uuid := gen_random_uuid(); v_doc uuid; v_kind text := case when p_invoice is null then 'unallocated' else 'instalment' end;
begin
  insert into private.sales_payment_requests(case_id, invoice_id, kind, amount_cents, method, paid_date, payer_name, description, state, created_by)
  values (p_case, p_invoice, v_kind, p_cents, 'cash', p_day, 'Fixture', 'Fixture money', 'confirmed', v_by) returning id into v_request;
  insert into private.sales_payments(id, case_id, request_id, kind, amount_cents, method, paid_date, payer_name, description, confirmed_by, voided_by, voided_at, void_reason)
  values (v_payment, p_case, v_request, v_kind, p_cents, 'cash', p_day, 'Fixture', 'Fixture money', v_by, case when p_is_void then v_by end, case when p_is_void then now() end, case when p_is_void then 'Fixture' end);
  v_doc := pg_temp.mk_doc(p_case, 'receipt', case when p_is_void then 'cancelled' else 'issued' end, p_number, '{"description":"Fixture money"}', p_day);
  insert into private.sales_receipts(case_id, root_payment_id, payment_id, document_id, is_active) values (p_case, v_payment, v_payment, v_doc, not p_is_void);
  if p_invoice is not null and not p_is_void then
    insert into private.sales_allocations(case_id, root_payment_id, invoice_id, amount_cents, source_kind, source_id, actor_id) values (p_case, v_payment, p_invoice, p_cents, 'confirmation', v_payment, v_by);
  end if;
  return v_payment;
end $$;

do $$
declare
  v_exec constant uuid := '96000000-0000-4000-a000-000000000001'; v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_bkp uuid; v_trv uuid; v_off uuid; v_contract uuid; v_ids uuid[]; v_payment uuid; v_refund uuid; r jsonb; n jsonb; b record;
begin
  v_bkp := pg_temp.mk_case('RP-BKP', 'BAAN_KUNAPAP', 'contracted');
  v_trv := pg_temp.mk_case('RP-TRV', 'TARAVILLE', 'contracted');
  v_off := pg_temp.mk_case('RP-OFF', 'TARAVILLE', 'cancelled');
  -- BKP: a bill of 100 with 40 received and 60 recorded but not confirmed, a second bill that a contract change cut from 50 to 45, and a replaced receipt.
  v_contract := pg_temp.mk_doc(v_bkp, 'contract', 'signed', 'RP-C1', '{"total_cents":"1000"}', '2019-03-10');
  v_ids := pg_temp.mk_bill(v_bkp, v_contract, 'RP-I1', v_today - 1, null, '{100}');
  perform pg_temp.mk_receipt(v_bkp, 'RP-R1', 40, '2019-03-31', v_ids[1], false);
  perform pg_temp.mk_receipt(v_bkp, 'RP-R0', 41, '2019-03-31', v_ids[1], true);
  perform pg_temp.mk_receipt(v_bkp, 'RP-R9', 7, '2019-02-28', null, false);
  insert into private.sales_payment_requests(case_id, invoice_id, kind, amount_cents, method, paid_date, payer_name, description, state, created_by)
  values (v_bkp, v_ids[1], 'instalment', 60, 'cash', v_today, 'Fixture', 'Fixture money', 'pending', v_exec);
  v_ids := pg_temp.mk_bill(v_bkp, v_contract, 'RP-I2', v_today + 8, null, '{50}');
  insert into private.sales_invoice_adjustments(case_id, invoice_id, agreement_id, amount_cents, reason, created_by, created_at)
  values (v_bkp, v_ids[1], v_contract, -5, 'Fixture', v_exec, now() + interval '1 second');
  -- Taraville: one transfer-day paper over two instalments, the first one paid, then 5 of it paid back.
  v_contract := pg_temp.mk_doc(v_trv, 'contract', 'signed', 'RP-C2', '{"total_cents":"3000"}', '2019-04-01');
  v_ids := pg_temp.mk_bill(v_trv, v_contract, 'RP-I3', v_today + 7, 'transfer', '{200,30}');
  v_payment := pg_temp.mk_receipt(v_trv, 'RP-R2', 200, '2019-03-01', v_ids[1], false);
  insert into private.sales_refund_requests(case_id, root_payment_id, amount_cents, reason, requested_by, state, decided_by, decided_at)
  values (v_trv, v_payment, 5, 'Fixture', v_exec, 'paid', '96000000-0000-4000-a000-000000000002', now()) returning id into v_refund;
  insert into private.sales_payouts(case_id, refund_id, amount_cents, method, paid_date, proof_path, document_id, paid_by)
  values (v_trv, v_refund, 5, 'cash', '2019-03-20', 'fixture', pg_temp.mk_doc(v_trv, 'refund', 'issued', 'RP-F1', '{}', '2019-03-20'), v_exec);
  update private.sales_cases set handover_date = '2019-03-05' where id in (v_trv, v_off);
  -- Cancelled in April: its March contract still counts as signed, its bill and its handover do not count.
  v_contract := pg_temp.mk_doc(v_off, 'contract', 'signed', 'RP-C3', '{"total_cents":"500"}', '2019-03-31');
  perform pg_temp.mk_bill(v_off, v_contract, 'RP-I4', v_today, null, '{70}');
  insert into private.sales_events(case_id, actor_id, action, created_at) values (v_off, v_exec, 'case.closeout', '2019-04-01 00:30+07');
  -- Two real leads half an hour either side of midnight in Bangkok. The fixtures' own leads are trial data and never count.
  insert into public.leads(brand, first_name, last_name, phone, owner_id, created_by, create_request_id, create_payload_hash, privacy_mode, created_at)
  select 'TARAVILLE', 'Fixture', 'RP', '0000000000', v_exec, v_exec, gen_random_uuid(), repeat('0',64), 'real', t from unnest(array['2019-03-31 23:30+07','2019-04-01 00:30+07']::timestamptz[]) t;

  select count(*) n, sum(o.outstanding_cents) owed into b from private.sales_open_bills() o where o.case_id in (v_bkp, v_trv, v_off);
  assert b.n = 3 and b.owed = 60 + 45 + 30, 'one row per paper, and none for a cancelled project';
  select * into b from private.sales_open_bills() o where o.case_id = v_bkp order by due_date limit 1;
  assert (b.billed_cents, b.outstanding_cents, b.waiting_cents) = (100, 60, 60), 'part paid, the rest waits for confirmation';
  select * into b from private.sales_open_bills() o where o.case_id = v_bkp order by due_date desc limit 1;
  assert (b.billed_cents, b.outstanding_cents, b.waiting_cents) = (45, 45, 0), 'a contract change is not money received';
  select * into b from private.sales_open_bills() o where o.case_id = v_trv;
  assert (b.billed_cents, b.outstanding_cents, b.label) = (230, 30, 'งวด 2'), 'a transfer-day paper is one bill';
  assert (select count(*) from private.sales_open_bills(v_today + 7) o where o.case_id in (v_bkp, v_trv)) = 2, 'the limit on the due date';

  perform pg_temp.as_user(v_exec);
  r := public.sales_bill_report('2019-03-01', '2019-03-31', null);
  assert (select array_agg(x->>'number' || ' ' || (x->>'amount_cents') || ' ' || (x->>'bills') order by x->>'number') from jsonb_array_elements(r->'receipts') x)
    = array['RP-R1 40 ["RP-I1"]', 'RP-R2 200 ["RP-I3"]'], 'receipts of the period, first and last day included, replaced ones left out';
  assert public.sales_bill_report('2019-02-28', '2019-02-28', 'BAAN_KUNAPAP')->'receipts'->0->'bills' = '[]', 'money without a bill';
  assert jsonb_array_length(public.sales_bill_report('2019-03-01', '2019-03-31', 'TARAVILLE')->'receipts') = 1, 'brand';
  assert not exists(select 1 from jsonb_array_elements(public.sales_bill_report('2019-03-01', '2019-03-31', 'TARAVILLE')->'bills') x where x->>'brand' <> 'TARAVILLE'), 'brand of the bills';
  assert (select count(*) from jsonb_array_elements(r->'bills') x where (x->>'due_date')::date <= v_today + 7) = (public.sales_dashboard_overview(null)->>'dueCount')::int, 'the overview and the report agree';

  r := public.company_report('2019-03-01', '2019-03-31', '2019-02-01', '2019-02-28'); n := r->'now';
  assert n->'sales'->'received_cents' = '{"BAAN_KUNAPAP":"40","TARAVILLE":"200"}' and n->'sales'->'receipts' = '{"BAAN_KUNAPAP":"1","TARAVILLE":"1"}', 'received';
  assert r->'prev'->'sales'->'received_cents' = '{"BAAN_KUNAPAP":"7"}', 'the period before';
  assert n->>'refunded_cents' = '5', 'refunds';
  assert n->'billed' = '{"count":4,"cents":"450"}', 'bills written in the period';
  assert n->'sales'->'signed' = '{"BAAN_KUNAPAP":"1","TARAVILLE":"1"}' and n->'sales'->'signed_cents' = '{"BAAN_KUNAPAP":"1000","TARAVILLE":"500"}', 'signed, cancelled later or not';
  assert n->'sales'->'handover' = '{"TARAVILLE":"1"}' and n->'sales'->'opened' = '{"BAAN_KUNAPAP":"1","TARAVILLE":"2"}', 'handover and opened';
  assert n->'sales'->'leads' = '{"TARAVILLE":"1"}', 'leads by the Bangkok day, without trial data';
  assert not n->'sales' ? 'cancelled' and public.company_report('2019-04-01', '2019-04-30', '2019-03-01', '2019-03-31')->'now'->'sales'->'cancelled' = '{"TARAVILLE":"1"}', 'cancelled on the day the button was pressed';
  assert n->'people' = jsonb_build_array(jsonb_build_object('id', v_exec, 'name', 'Report Executive', 'leads', 1, 'opened', 3, 'signed', 2, 'signed_cents', '1500', 'received_cents', '240')), 'one line per person';
  assert (select count(*) from jsonb_array_elements(r->'months')) = 12 and r->'months'->2 = '{"month":"2019-03","spent_cents":"0","received_cents":"240"}', 'twelve months of the year';
  assert (select sum((g.value->>'cents')::numeric) from jsonb_each(r->'open') g) = (select sum(outstanding_cents) from private.sales_open_bills()), 'every unpaid bill is in one group';

  -- Costs are the rows of ค่าใช้จ่าย, so the two pages must show the same amounts.
  perform public.stock_record_project_payment((select project_id from private.sales_cases where id = v_bkp), null,
    (select id from private.stock_expense_categories where is_active order by account_code limit 1), 'Fixture payee', null, '2019-03-05', null, '1234', '0', null, false, gen_random_uuid());
  assert (select sum(value::numeric) from jsonb_each_text(public.company_report('2019-03-01', '2019-03-31', '2019-02-01', '2019-02-28')->'now'->'costs')) = 1234, 'the cost of the period';
  n := public.company_report('2000-01-01', '2099-12-31', '1999-01-01', '1999-12-31')->'now';
  r := public.stock_cost_list(p_project_id => null, p_company => null, p_kind => null, p_group => null, p_category_id => null, p_payee => null, p_search => null,
    p_from => '2000-01-01', p_to => '2099-12-31', p_unpaid_only => false, p_limit => 1, p_offset => 0);
  assert (select bool_and(coalesce(n->'costs'->>g.key, '0') = g.value->>'amount_cents') from jsonb_each(r->'groups') g), 'costs equal the cost page';
  assert (select coalesce(sum((x->>'cents')::numeric), 0) from jsonb_array_elements(n->'sites') x) = (select coalesce(sum(value::numeric), 0) from jsonb_each_text(n->'costs')), 'sites add up to the groups';

  perform pg_temp.expect_error('select public.company_report(''2019-03-31'',''2019-03-01'',''2019-02-01'',''2019-02-28'')', 'invalid_date_range');
  perform pg_temp.expect_error('select public.sales_bill_report(null,''2019-03-01'',null)', 'invalid_date_range');
  perform pg_temp.expect_error('select public.sales_bill_report(''2019-03-01'',''2019-03-01'',''OTHER'')', 'invalid_brand');
  perform pg_temp.as_user('96000000-0000-4000-a000-000000000002');
  perform pg_temp.expect_error('select public.company_report(''2019-03-01'',''2019-03-31'',''2019-02-01'',''2019-02-28'')', 'executive_required');
  perform pg_temp.expect_error('select public.sales_bill_report(''2019-03-01'',''2019-03-31'',null)', 'executive_required');
  assert not has_function_privilege('anon', 'public.company_report(date,date,date,date)', 'execute') and not has_function_privilege('anon', 'public.sales_bill_report(date,date,text)', 'execute')
    and not has_function_privilege('authenticated', 'private.company_report_period(date,date)', 'execute') and not has_function_privilege('authenticated', 'private.sales_open_bills(date)', 'execute'), 'who may call';
  raise notice 'company-report PASS';
end $$;

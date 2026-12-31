-- Disposable local PostgreSQL after all migrations. Run ONLY inside a transaction that is rolled back:
--   psql "$DB" -X -v ON_ERROR_STOP=1 -c begin -f supabase/checks/billing-note.check.sql -c rollback
-- TV-1: the billing note for extra work - who may issue it and when, its number series, what it freezes, and that it never counts as money.
-- Two issues at the same moment need two connections: scripts/billing-note.check.mts.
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


create function pg_temp.mk_case(p_code text, p_brand text, p_status text) returns uuid language plpgsql as $$
declare
  v_exec constant uuid := '94000000-0000-4000-a000-000000000001';
  v_lead uuid := gen_random_uuid(); v_customer uuid := gen_random_uuid(); v_case uuid := gen_random_uuid();
  v_unit uuid; v_project uuid; v_development uuid; v_contract uuid; v_instalment uuid; v_invoice uuid;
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
  values (v_case, p_code, p_brand, v_lead, v_project, v_unit, v_customer, v_exec, p_status,
    jsonb_build_object('full_name', 'Fixture ' || p_code, 'phone', '000-000-0000'), v_exec);
  if p_status in ('contracted', 'completed') then
    insert into private.sales_documents(case_id, kind, state, revision, payload, customer_snapshot, issuer_snapshot, created_by)
    values (v_case, 'contract', 'signed', 1, '{"contract_paper":{"employer_national_id":"0000000000001"}}', '{}', '{}', v_exec) returning id into v_contract;
    insert into private.sales_instalments(case_id, contract_id, position, label, gross_cents, credit_cents, needs_acceptance)
    values (v_case, v_contract, 1, 'งวด 1', 10000, 0, false) returning id into v_instalment;
    insert into private.sales_documents(case_id, kind, number, state, revision, payload, customer_snapshot, issuer_snapshot, created_by)
    values (v_case, 'invoice', 'FIX-I-' || substr(p_code, 6), 'issued', 1, '{"net_cents":"10000"}', '{}', '{}', v_exec) returning id into v_invoice;
    insert into private.sales_invoices(case_id, document_id, instalment_id, gross_cents, credit_cents, due_date) values (v_case, v_invoice, v_instalment, 10000, 0, current_date);
  end if;
  return v_case;
end $$;

create temp table fx(name text primary key, id uuid);
create function pg_temp.id(p_name text) returns uuid language sql as $$ select id from fx where name = p_name $$;
create function pg_temp.version(p_name text) returns bigint language sql as $$ select version from private.sales_cases where id = pg_temp.id(p_name) $$;
-- A valid note of two items, 42,000 + 18,000.50 baht, with one part replaced.
create function pg_temp.input(p_sequence text, p_change jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('number', 'INV' || private.sales_billing_note_year() || '-' || p_sequence, 'category', 'รับสร้างบ้าน',
    'instalment_from', 1, 'instalment_to', 2, 'payment_condition', 'ชำระ ณ วันที่ได้รับใบวางบิล', 'seller_name', '', 'seller_phone', '',
    'items', '[{"title":" หลังคาโรงรถ ","detail":"โครงเหล็ก","amount_cents":"4200000","remark":""},{"title":"รั้ว","amount_cents":"1800050"}]'::jsonb) || p_change
$$;
create function pg_temp.issue(p_name text, p_sequence text, p_change jsonb default '{}') returns uuid language sql as $$
  select (public.sales_issue_billing_note(pg_temp.id(p_name), pg_temp.version(p_name), pg_temp.input(p_sequence, p_change), gen_random_uuid())->>'document_id')::uuid
$$;
create function pg_temp.refuse(p_name text, p_sequence text, p_change jsonb, p_state text, p_message text) returns void language sql as $$
  select pg_temp.expect_error(format('select pg_temp.issue(%L,%L,%L)', p_name, p_sequence, p_change), p_state, p_message)
$$;
create function pg_temp.save_company(p_brand text, p_change jsonb) returns void language sql as $$
  select public.sales_save_issuer(p_brand, coalesce((select version from private.sales_issuers where brand = p_brand), 0),
    '{"legal_name":"Fixture Company","address":"Fixture address","tax_id":"","contact":"000-000-0000"}'::jsonb || p_change, gen_random_uuid())
$$;

insert into auth.users(id) select ('94000000-0000-4000-a000-00000000000' || n)::uuid from generate_series(1, 4) n;
insert into public.staff(id, full_name, role, is_active) values
 ('94000000-0000-4000-a000-000000000001', 'Note Executive', 'executive', true),
 ('94000000-0000-4000-a000-000000000002', 'Note Biller', 'sale', true),
 ('94000000-0000-4000-a000-000000000003', 'Note Viewer', 'sale', true),
 ('94000000-0000-4000-a000-000000000004', 'Note Blind', 'sale', true)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
-- Biller: both rights. Viewer: may not issue. Blind: may issue but not see money.
insert into private.sales_capabilities(staff_id, action, enabled, scope, changed_by)
select s.id, a, (a = 'billing.issue' and s.id::text ~ '[24]$') or (a = 'financial.view' and s.id::text ~ '[23]$'), 'all', '94000000-0000-4000-a000-000000000001'
from public.staff s cross join unnest(array['case.view','billing.issue','financial.view']) a where s.id::text like '94000000-%' and s.role = 'sale'
on conflict (staff_id, action) do update set enabled = excluded.enabled, scope = 'all';

delete from private.sales_issuers;
-- Notes another check left behind would move the series; everything here is rolled back.
alter table private.sales_documents disable trigger sales_documents_immutable;
delete from private.sales_documents where kind = 'billing_note';
alter table private.sales_documents enable trigger sales_documents_immutable;
insert into fx select s, pg_temp.mk_case('NOTE-' || s, 'BAAN_KUNAPAP', s) from unnest(array['draft','reserved','contracted','completed','cancelled']) s;
insert into fx select 'other', pg_temp.mk_case('NOTE-other', 'BAAN_KUNAPAP', 'contracted');
insert into fx select 'taraville', pg_temp.mk_case('NOTE-taraville', 'TARAVILLE', 'contracted');

-- ===== The company: accounts are kept when a form does not send them, and the reverse =====
select pg_temp.as_user('94000000-0000-4000-a000-000000000002');
select pg_temp.refuse('contracted', '0005', '{}', '22023', 'issuer_configuration_required');
select pg_temp.expect_error($q$select pg_temp.save_company('BAAN_KUNAPAP','{}')$q$, '42501', 'executive_required');
select pg_temp.as_user('94000000-0000-4000-a000-000000000001');
select pg_temp.save_company('BAAN_KUNAPAP', '{"contract_text":"Fixture terms","contract_text_approved":true}');
select pg_temp.as_user('94000000-0000-4000-a000-000000000002');
select pg_temp.refuse('contracted', '0005', '{}', '22023', 'billing_note_accounts_required');
select pg_temp.as_user('94000000-0000-4000-a000-000000000001');
do $$
declare v_bad jsonb; v_account jsonb := '{"bank":"ธนาคารตัวอย่าง","account_name":"Fixture","account_number":"000-0-00000-1"}';
begin
  foreach v_bad in array array['{}'::jsonb, 'null', '"x"', '[1]', jsonb_build_array(v_account || '{"bank":" "}'), jsonb_build_array(v_account - 'account_number'),
    jsonb_build_array(v_account || '{"branch":"x"}'), jsonb_build_array(v_account || '{"account_number":1}'),
    jsonb_build_array(v_account || jsonb_build_object('account_number', repeat('0', 41))),
    (select jsonb_agg(v_account) from generate_series(1, 7))]
  loop
    perform pg_temp.expect_error(format('select pg_temp.save_company(%L,%L)', 'BAAN_KUNAPAP', jsonb_build_object('payment_accounts', v_bad)), '22023', 'invalid_issuer');
  end loop;
  perform pg_temp.expect_error(format('select pg_temp.save_company(%L,%L)', 'BAAN_KUNAPAP', jsonb_build_object('payment_contact', repeat('x', 201))), '22023', 'invalid_issuer');
  perform pg_temp.save_company('BAAN_KUNAPAP', jsonb_build_object('payment_accounts', (select jsonb_agg(v_account) from generate_series(1, 6))));
end $$;
select pg_temp.save_company('BAAN_KUNAPAP', '{"contract_text":"Fixture terms","contract_text_approved":true,"payment_contact":" 000-000-0000 ",
  "payment_accounts":[{"bank":" ธนาคารตัวอย่าง ","account_name":"Fixture","account_number":"000-0-00000-1"}]}');
select pg_temp.save_company('BAAN_KUNAPAP', '{"legal_name":"Fixture Renamed","contract_text":"Fixture terms","contract_text_approved":true}');
do $$ declare v private.sales_issuers; begin
  select * into v from private.sales_issuers where brand = 'BAAN_KUNAPAP';
  if v.legal_name <> 'Fixture Renamed' or v.payment_contact <> '000-000-0000'
    or v.payment_accounts <> '[{"bank":"ธนาคารตัวอย่าง","account_name":"Fixture","account_number":"000-0-00000-1"}]' then
    raise exception 'Saving the company without the new keys lost the accounts: %', to_jsonb(v); end if;
end $$;

-- ===== What the money pages say before any note =====
create function pg_temp.money() returns jsonb language sql as $$
  select jsonb_build_object('dashboard', public.sales_dashboard_overview('BAAN_KUNAPAP'),
    'bills', public.sales_bill_report(current_date - 400, current_date + 400, 'BAAN_KUNAPAP'),
    'reports', public.company_report(current_date - 30, current_date + 1, current_date - 60, current_date - 31),
    -- Issuing raises the version of the project, which this answer carries along; everything else must match.
    'summary', (select jsonb_agg(row #- '{finance,version}' #- '{agreement,version}') from jsonb_array_elements(public.sales_executive_summary(current_date - 30, current_date + 1)) row),
    'case', public.sales_financial_detail(pg_temp.id('contracted')) - array['documents','version','issuer'],
    'agreement', public.sales_agreement_detail(pg_temp.id('contracted')) - 'version')
$$;
select pg_temp.as_user('94000000-0000-4000-a000-000000000001');
create temp table before_note as select pg_temp.money() as money;
do $$ begin
  if (select money->'bills' from before_note)::text not like '%FIX-I-contracted%' then raise exception 'The fixture invoice must show in the bills, or the comparison proves nothing'; end if;
end $$;

-- ===== Who and when =====
select pg_temp.as_user('94000000-0000-4000-a000-000000000002');
select pg_temp.refuse(n, '0005', '{}', '22023', 'billing_note_unavailable') from unnest(array['draft','reserved','cancelled','taraville']) n;
select pg_temp.expect_error(format('select public.sales_issue_billing_note(%L,99,pg_temp.input(%L),gen_random_uuid())', pg_temp.id('contracted'), '0005'), 'PT409', 'stale_case');
select pg_temp.as_user('94000000-0000-4000-a000-000000000003');
select pg_temp.refuse('contracted', '0005', '{}', '42501', 'sales_permission_denied');
select pg_temp.expect_error(format('select public.sales_next_billing_note(%L)', pg_temp.id('contracted')), '42501', 'sales_permission_denied');
select pg_temp.as_user('94000000-0000-4000-a000-000000000004');
select pg_temp.refuse('contracted', '0005', '{}', '42501', 'sales_permission_denied');
select pg_temp.expect_error(format('select public.sales_next_billing_note(%L)', pg_temp.id('contracted')), '42501', 'sales_permission_denied');

-- ===== What the input may be =====
select pg_temp.as_user('94000000-0000-4000-a000-000000000002');
do $$
declare v_bad jsonb; v_item jsonb := '{"title":"รั้ว","amount_cents":"100"}'; v_year text := private.sales_billing_note_year();
begin
  if v_year <> right((extract(year from now() at time zone 'Asia/Bangkok')::integer + 543)::text, 2) then raise exception 'Wrong year %', v_year; end if;
  foreach v_bad in array array[
    '{"number":null}'::jsonb, '{"number":"0005"}', jsonb_build_object('number', 'INV' || v_year || '-005'), jsonb_build_object('number', 'INV' || v_year || '-0000'),
    jsonb_build_object('number', 'INV' || v_year || '-00005'), jsonb_build_object('number', 'INV' || v_year || '-10000'),
    '{"category":1}', jsonb_build_object('category', repeat('x', 101)), '{"payment_condition":" "}', jsonb_build_object('payment_condition', repeat('x', 301)),
    '{"instalment_from":null}', '{"instalment_from":3}', '{"instalment_from":0}', '{"instalment_from":1.5}', '{"instalment_to":100}', '{"instalment_from":"1"}',
    jsonb_build_object('seller_name', repeat('x', 201)), jsonb_build_object('seller_phone', repeat('0', 41)), '{"amount_cents":"1"}',
    jsonb_build_object('payment_contact', repeat('x', 201)), '{"payment_contact":1}',
    '{"items":[]}', '{"items":{}}', '{"items":[1]}', jsonb_build_object('items', (select jsonb_agg(v_item) from generate_series(1, 21))),
    jsonb_build_object('items', jsonb_build_array(v_item || '{"amount_cents":"0"}')), jsonb_build_object('items', jsonb_build_array(v_item || '{"amount_cents":"-100"}')),
    jsonb_build_object('items', jsonb_build_array(v_item || '{"amount_cents":100}')), jsonb_build_object('items', jsonb_build_array(v_item - 'amount_cents')),
    jsonb_build_object('items', jsonb_build_array(v_item || '{"title":" "}')), jsonb_build_object('items', jsonb_build_array(v_item || '{"extra":"x"}')),
    jsonb_build_object('items', jsonb_build_array(v_item || jsonb_build_object('remark', repeat('x', 201))))]
  loop perform pg_temp.refuse('contracted', '0005', v_bad, '22023', 'invalid_billing_note'); end loop;
  perform pg_temp.refuse('contracted', '0005', jsonb_build_object('number', 'INV' || lpad(((v_year::integer + 99) % 100)::text, 2, '0') || '-0005'), '22023', 'billing_note_year_changed');
end $$;

-- ===== Issue: the series, the total, the snapshots =====
do $$
declare v_next jsonb; v_id uuid; v_doc private.sales_documents; v_request uuid := gen_random_uuid(); v_version bigint; v_first jsonb; v_row jsonb;
  v_year text := private.sales_billing_note_year();
begin
  if public.sales_next_billing_note(pg_temp.id('contracted')) <> jsonb_build_object('year', v_year, 'next', null) then raise exception 'A year with no note must suggest nothing'; end if;
  -- A note of another year does not move this one.
  insert into private.sales_documents(case_id, kind, number, state, revision, payload, customer_snapshot, issuer_snapshot, created_by)
  values (pg_temp.id('other'), 'billing_note', 'INV01-0777', 'issued', 1, '{"items":[]}', '{}', '{}', '94000000-0000-4000-a000-000000000001');
  if public.sales_next_billing_note(pg_temp.id('contracted'))->'next' <> 'null' then raise exception 'Years are separate'; end if;

  v_version := pg_temp.version('contracted');
  v_first := public.sales_issue_billing_note(pg_temp.id('contracted'), v_version, pg_temp.input('0005'), v_request);
  if v_first <> public.sales_issue_billing_note(pg_temp.id('contracted'), v_version, pg_temp.input('0005'), v_request)
    or (select count(*) from private.sales_documents where case_id = pg_temp.id('contracted') and kind = 'billing_note') <> 1 then
    raise exception 'The same request must give one note'; end if;
  v_id := (v_first->>'document_id')::uuid;
  select * into v_doc from private.sales_documents where id = v_id;
  if v_doc.number <> 'INV' || v_year || '-0005' or v_doc.state <> 'issued' or v_doc.revision <> 1 or v_doc.finalized_at is null
    or v_doc.document_date <> (now() at time zone 'Asia/Bangkok')::date
    or v_doc.payload->>'amount_cents' <> '6000050' or v_doc.payload->>'biller_name' <> 'Note Biller' or v_doc.payload->'is_synthetic' <> 'true'
    or v_doc.payload->'items'->0->>'title' <> 'หลังคาโรงรถ' or v_doc.payload->'items'->1->>'detail' <> ''
    or v_doc.payload->'instalment_to' <> '2' or v_doc.customer_snapshot->>'tax_id' <> '0000000000001' or v_doc.customer_snapshot->>'full_name' <> 'Fixture NOTE-contracted'
    or v_doc.issuer_snapshot->'payment_accounts'->0->>'account_number' <> '000-0-00000-1' or v_doc.issuer_snapshot->>'payment_contact' <> '000-000-0000' then
    raise exception 'Unexpected note %', to_jsonb(v_doc); end if;
  if public.sales_document_detail(v_id)->>'kind' <> 'billing_note' then raise exception 'The note must open'; end if;
  select value into v_row from jsonb_array_elements(public.sales_financial_detail(pg_temp.id('contracted'))->'documents') where value->>'kind' = 'billing_note';
  if v_row->>'first_item_title' <> 'หลังคาโรงรถ' or v_row->>'item_count' <> '2' or v_row->>'amount_cents' <> '6000050' then raise exception 'Unexpected row %', v_row; end if;
  if public.sales_financial_detail(pg_temp.id('contracted'))->'issuer'->'payment_accounts'->0->>'bank' <> 'ธนาคารตัวอย่าง' then raise exception 'The project page needs the accounts'; end if;

  perform pg_temp.refuse('contracted', '0005', '{}', 'PT409', 'billing_note_number_taken');
  if public.sales_next_billing_note(pg_temp.id('completed'))->'next' <> '6' then raise exception 'The series is one for the company'; end if;
  perform pg_temp.issue('completed', '0012', '{"instalment_from":null,"instalment_to":null,"payment_contact":""}');
  if public.sales_next_billing_note(pg_temp.id('contracted'))->'next' <> '13' then raise exception 'Next is the highest plus one'; end if;
  v_id := pg_temp.issue('contracted', '0006', '{"items":[{"title":"รั้ว","amount_cents":"100"}],"payment_contact":" Fixture Person 000 "}');
  -- A contact typed on a note stays on that note: blank stays blank, and the company setting is not touched.
  if (select issuer_snapshot->>'payment_contact' from private.sales_documents where id = v_id) <> 'Fixture Person 000'
    or (select payload ? 'payment_contact' from private.sales_documents where id = v_id)
    or (select issuer_snapshot->>'payment_contact' from private.sales_documents where kind = 'billing_note' and number like '%-0012') <> ''
    or (select payment_contact from private.sales_issuers where brand = 'BAAN_KUNAPAP') <> '000-000-0000' then raise exception 'The contact belongs to its note'; end if;
end $$;

-- ===== Three notes later, every money page says what it said =====
select pg_temp.as_user('94000000-0000-4000-a000-000000000001');
do $$ declare v_key text; begin
  for v_key in select a.key from before_note, jsonb_each(money) a join jsonb_each(pg_temp.money()) b on b.key = a.key where a.value <> b.value loop
    raise exception 'A billing note changed %', v_key; end loop;
end $$;

-- ===== Later settings leave an issued note alone, and nothing may edit it =====
select pg_temp.as_user('94000000-0000-4000-a000-000000000001');
select pg_temp.save_company('BAAN_KUNAPAP', '{"payment_accounts":[{"bank":"New","account_name":"New","account_number":"000-0-00000-2"}],"payment_contact":""}');
do $$ begin
  if exists(select 1 from private.sales_documents where kind = 'billing_note' and number not like 'INV01-%'
    and issuer_snapshot->'payment_accounts'->0->>'account_number' <> '000-0-00000-1') then raise exception 'An issued note changed'; end if;
  perform pg_temp.expect_error($q$update private.sales_documents set payload = payload || '{"amount_cents":"1"}' where kind = 'billing_note'$q$, '42501', 'issued_document_immutable');
end $$;

-- ===== Cancel: every status, a reason, once =====
select pg_temp.as_user('94000000-0000-4000-a000-000000000002');
do $$
declare v_status text; v_id uuid; v_version bigint; v_request uuid := gen_random_uuid(); v_result jsonb; n integer := 20; v_year text := private.sales_billing_note_year();
begin
  foreach v_status in array array['draft','reserved','contracted','completed','cancelled'] loop
    n := n + 1; v_id := pg_temp.issue('other', '00' || n);
    update private.sales_cases set status = v_status where id = pg_temp.id('other');
    v_version := pg_temp.version('other');
    perform pg_temp.expect_error(format('select public.sales_cancel_billing_note(%L,%s,%L,gen_random_uuid())', v_id, v_version, '  '), '22023', 'billing_note_cancel_reason_required');
    perform pg_temp.expect_error(format('select public.sales_cancel_billing_note(%L,%s,%L,gen_random_uuid())', v_id, v_version - 1, 'x'), 'PT409', 'stale_case');
    perform pg_temp.as_user('94000000-0000-4000-a000-000000000003');
    perform pg_temp.expect_error(format('select public.sales_cancel_billing_note(%L,%s,%L,gen_random_uuid())', v_id, v_version, 'x'), '42501', 'sales_permission_denied');
    perform pg_temp.as_user('94000000-0000-4000-a000-000000000002');
    v_request := gen_random_uuid();
    v_result := public.sales_cancel_billing_note(v_id, v_version, ' Wrong amount ', v_request);
    if v_result <> public.sales_cancel_billing_note(v_id, v_version, ' Wrong amount ', v_request) then raise exception 'Replay must give the same answer'; end if;
    if not exists(select 1 from private.sales_documents where id = v_id and state = 'cancelled' and cancel_reason = 'Wrong amount' and number is not null) then
      raise exception 'Not cancelled in %', v_status; end if;
    perform pg_temp.expect_error(format('select public.sales_cancel_billing_note(%L,%s,%L,gen_random_uuid())', v_id, pg_temp.version('other'), 'x'), '22023', 'billing_note_unavailable');
    update private.sales_cases set status = 'contracted' where id = pg_temp.id('other');
  end loop;
  -- The number of a cancelled note stays used and still counts.
  perform pg_temp.refuse('contracted', '0025', '{}', 'PT409', 'billing_note_number_taken');
  if public.sales_next_billing_note(pg_temp.id('contracted'))->'next' <> '26' then raise exception 'Cancelled notes count'; end if;
  -- Only a billing note is cancelled here.
  perform pg_temp.expect_error(format('select public.sales_cancel_billing_note(%L,%s,%L,gen_random_uuid())',
    (select id from private.sales_documents where case_id = pg_temp.id('contracted') and kind = 'contract'), pg_temp.version('contracted'), 'x'), '22023', 'billing_note_unavailable');
  -- 1000 comes after 0999.
  perform pg_temp.issue('contracted', '0999');
  if public.sales_next_billing_note(pg_temp.id('contracted'))->'next' <> '1000' then raise exception 'Next after 999'; end if;
  perform pg_temp.issue('contracted', '1000');
end $$;

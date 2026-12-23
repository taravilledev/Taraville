-- Disposable local PostgreSQL ONLY, after all migrations. Run as:
--   psql "$DB" -X -v ON_ERROR_STOP=1 -c begin -f supabase/checks/free-design-papers.check.sql -c rollback
-- ADR 0092: papers of a free-design case carry the mark, and an issued paper keeps the one it was issued with.
do $$ begin
  if current_user <> 'postgres' then raise exception 'Run in the disposable local database as postgres'; end if;
end $$;

create function pg_temp.as_user(p_id text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_id, true)
$$;
create function pg_temp.ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin if p_cond is not true then raise exception 'FAILED: %', p_msg; end if; end $$;

insert into auth.users(id) values ('97000000-0000-4000-a000-000000000001');
insert into public.staff(id, full_name, role, is_active)
values ('97000000-0000-4000-a000-000000000001', 'Free design Executive', 'executive', true)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
insert into private.sales_issuers(brand, legal_name, address, updated_by)
values ('BAAN_KUNAPAP', 'Fixture BKP', 'Fixture address', '97000000-0000-4000-a000-000000000001')
on conflict (brand) do nothing;
insert into public.leads(id, brand, first_name, last_name, phone, owner_id, created_by, create_request_id, create_payload_hash, privacy_mode)
values ('97100000-0000-4000-a000-000000000001', 'BAAN_KUNAPAP', 'Fixture', 'Free design', '0000000000',
  '97000000-0000-4000-a000-000000000001', '97000000-0000-4000-a000-000000000001', gen_random_uuid(), repeat('0',64), 'synthetic');
insert into private.sales_customers(id, brand, full_name, created_by)
values ('97200000-0000-4000-a000-000000000001', 'BAAN_KUNAPAP', 'Fixture Free design', '97000000-0000-4000-a000-000000000001');
insert into public.projects(id, code, brand, lead_id, created_by, create_request_id)
values ('97500000-0000-4000-a000-000000000001', 'FREE-DESIGN-PROJECT', 'BAAN_KUNAPAP', '97100000-0000-4000-a000-000000000001',
  '97000000-0000-4000-a000-000000000001', gen_random_uuid());
insert into private.sales_cases(id, code, brand, lead_id, project_id, customer_id, responsible_id, status, customer_snapshot, created_by)
values ('97300000-0000-4000-a000-000000000001', 'FREE-DESIGN-FIXTURE', 'BAAN_KUNAPAP', '97100000-0000-4000-a000-000000000001',
  '97500000-0000-4000-a000-000000000001', '97200000-0000-4000-a000-000000000001', '97000000-0000-4000-a000-000000000001', 'draft', '{"full_name":"Fixture Free design"}',
  '97000000-0000-4000-a000-000000000001');

select pg_temp.as_user('97000000-0000-4000-a000-000000000001');

create function pg_temp.case_version() returns bigint language sql as $$
  select version from private.sales_cases where id = '97300000-0000-4000-a000-000000000001' $$;
create function pg_temp.input() returns jsonb language sql as $$
  select '{"house":{"model":"M","stories":"1","bedrooms":"2","kitchens":"1","bathrooms":"1","usable_area":"100"},
    "total_cents":"100000","spec_rows":[],"exclusions":[]}'::jsonb $$;
-- Issues a revision and returns its document id.
create function pg_temp.issue(p_request uuid default gen_random_uuid()) returns uuid language sql as $$
  select (public.sales_issue_quotation('97300000-0000-4000-a000-000000000001', pg_temp.case_version(), pg_temp.input(), p_request)->>'document_id')::uuid $$;
create function pg_temp.doc(p_revision int) returns private.sales_documents language sql as $$
  select d from private.sales_documents d where case_id = '97300000-0000-4000-a000-000000000001' and kind = 'quotation' and revision = p_revision $$;


create function pg_temp.save_plan(p_instalments jsonb) returns void language plpgsql as $$
begin
  perform public.sales_save_design_plan('97300000-0000-4000-a000-000000000001', pg_temp.case_version(),
    jsonb_build_object('usable_area','60','tier','under150','note','') || case when p_instalments is null then '{}'::jsonb
      else jsonb_build_object('instalments',p_instalments) end, gen_random_uuid());
end $$;

do $$
declare v_contract private.sales_documents;
begin
  perform pg_temp.save_plan(null);
  perform pg_temp.issue();
  perform pg_temp.ok(not (pg_temp.doc(1)).payload ? 'design_fee_free', 'a paid design is not marked');

  perform pg_temp.save_plan('["0","0","0"]');
  perform pg_temp.ok((select total_cents = 0 and tier = 'under150' from private.sales_design_plans
    where case_id = '97300000-0000-4000-a000-000000000001'), 'free plan saves a zero total and keeps the area tier');
  perform pg_temp.issue();
  perform pg_temp.ok((pg_temp.doc(2)).payload->'design_fee_free' = 'true'::jsonb, 'a free design is marked on the quotation');

  insert into private.sales_documents(case_id, kind, revision, state, document_date, payload, customer_snapshot, issuer_snapshot, created_by)
  values ('97300000-0000-4000-a000-000000000001', 'contract', 1, 'draft', current_date, '{"design_fee_separate":true}', '{}', '{}',
    '97000000-0000-4000-a000-000000000001') returning * into v_contract;
  perform pg_temp.ok(v_contract.payload->'design_fee_free' = 'true'::jsonb, 'a free design is marked on the contract draft');

  perform pg_temp.save_plan(null);
  update private.sales_documents set state = 'awaiting_signature' where id = v_contract.id returning * into v_contract;
  perform pg_temp.ok(not v_contract.payload ? 'design_fee_free', 'locking a draft follows the current plan');
  perform pg_temp.save_plan('["0","0","0"]');
  update private.sales_documents set state = 'cancelled', cancel_reason = 'check',
    cancelled_by = '97000000-0000-4000-a000-000000000001', cancelled_at = now() where id = v_contract.id returning * into v_contract;
  perform pg_temp.ok(not v_contract.payload ? 'design_fee_free', 'an issued contract keeps its mark');

  insert into private.sales_documents(case_id, kind, revision, state, document_date, payload, customer_snapshot, issuer_snapshot, created_by)
  values ('97300000-0000-4000-a000-000000000001', 'contract', 2, 'draft', current_date, '{"design_fee_separate":false}', '{}', '{}',
    '97000000-0000-4000-a000-000000000001') returning * into v_contract;
  perform pg_temp.ok(not v_contract.payload ? 'design_fee_free', 'a contract that includes the design fee is not marked');
end $$;
select 'PASS: free design papers';

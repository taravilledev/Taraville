-- Disposable local PostgreSQL ONLY, after all migrations. Run as:
--   psql "$DB" -X -v ON_ERROR_STOP=1 -c begin -f supabase/checks/quotation-supersede.check.sql -c rollback
-- ADR 0075: issuing a new quotation revision cancels the older revisions that are still offered.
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
create function pg_temp.ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin if p_cond is not true then raise exception 'FAILED: %', p_msg; end if; end $$;

insert into auth.users(id) values ('98000000-0000-4000-a000-000000000001');
insert into public.staff(id, full_name, role, is_active)
values ('98000000-0000-4000-a000-000000000001', 'Supersede Executive', 'executive', true)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
insert into private.sales_issuers(brand, legal_name, address, updated_by)
values ('BAAN_KUNAPAP', 'Fixture BKP', 'Fixture address', '98000000-0000-4000-a000-000000000001')
on conflict (brand) do nothing;
insert into public.leads(id, brand, first_name, last_name, phone, owner_id, created_by, create_request_id, create_payload_hash, privacy_mode)
values ('98100000-0000-4000-a000-000000000001', 'BAAN_KUNAPAP', 'Fixture', 'Supersede', '0000000000',
  '98000000-0000-4000-a000-000000000001', '98000000-0000-4000-a000-000000000001', gen_random_uuid(), repeat('0',64), 'synthetic');
insert into private.sales_customers(id, brand, full_name, created_by)
values ('98200000-0000-4000-a000-000000000001', 'BAAN_KUNAPAP', 'Fixture Supersede', '98000000-0000-4000-a000-000000000001');
insert into public.projects(id, code, brand, lead_id, created_by, create_request_id)
values ('98500000-0000-4000-a000-000000000001', 'SUPERSEDE-PROJECT', 'BAAN_KUNAPAP', '98100000-0000-4000-a000-000000000001',
  '98000000-0000-4000-a000-000000000001', gen_random_uuid());
insert into private.sales_cases(id, code, brand, lead_id, project_id, customer_id, responsible_id, status, customer_snapshot, created_by)
values ('98300000-0000-4000-a000-000000000001', 'SUPERSEDE-FIXTURE', 'BAAN_KUNAPAP', '98100000-0000-4000-a000-000000000001',
  '98500000-0000-4000-a000-000000000001', '98200000-0000-4000-a000-000000000001', '98000000-0000-4000-a000-000000000001', 'draft', '{"full_name":"Fixture Supersede"}',
  '98000000-0000-4000-a000-000000000001');
insert into storage.objects(bucket_id, name)
values ('sales-evidence', '98300000-0000-4000-a000-000000000001/agreement/98400000-0000-4000-a000-000000000001.pdf');

select pg_temp.as_user('98000000-0000-4000-a000-000000000001');

create function pg_temp.case_version() returns bigint language sql as $$
  select version from private.sales_cases where id = '98300000-0000-4000-a000-000000000001' $$;
create function pg_temp.input() returns jsonb language sql as $$
  select '{"house":{"model":"M","stories":"1","bedrooms":"2","kitchens":"1","bathrooms":"1","usable_area":"100"},
    "total_cents":"100000","spec_rows":[],"exclusions":[]}'::jsonb $$;
-- Issues a revision and returns its document id.
create function pg_temp.issue(p_request uuid default gen_random_uuid()) returns uuid language sql as $$
  select (public.sales_issue_quotation('98300000-0000-4000-a000-000000000001', pg_temp.case_version(), pg_temp.input(), p_request)->>'document_id')::uuid $$;
create function pg_temp.doc(p_revision int) returns private.sales_documents language sql as $$
  select d from private.sales_documents d where case_id = '98300000-0000-4000-a000-000000000001' and kind = 'quotation' and revision = p_revision $$;

do $$
declare v_r1 uuid; v_r2 uuid; v_r3 uuid; v_req uuid := gen_random_uuid(); v_v1 bigint; v_cv bigint; d private.sales_documents;
begin
  v_r1 := pg_temp.issue();
  d := pg_temp.doc(1);
  perform pg_temp.ok(d.id = v_r1 and d.state = 'offered' and d.cancelled_at is null, 'rev 1 is offered after the first issue');
  v_v1 := d.version;

  v_cv := pg_temp.case_version();
  v_r2 := pg_temp.issue(v_req);
  d := pg_temp.doc(1);
  perform pg_temp.ok(d.state = 'cancelled', 'rev 1 cancelled by rev 2');
  perform pg_temp.ok(d.cancel_reason = 'ถูกแทนที่โดยฉบับที่ 2', 'rev 1 reason names rev 2, got ' || coalesce(d.cancel_reason, 'null'));
  perform pg_temp.ok(d.cancelled_by = '98000000-0000-4000-a000-000000000001', 'rev 1 cancelled_by is the caller');
  perform pg_temp.ok(d.cancelled_at is not null and d.version = v_v1 + 1, 'rev 1 version bumped once');
  perform pg_temp.ok((pg_temp.doc(2)).state = 'offered', 'rev 2 is offered');

  perform pg_temp.ok((select x->>'cancel_reason' from jsonb_array_elements(public.sales_agreement_detail('98300000-0000-4000-a000-000000000001')->'documents') x
    where x->>'id' = v_r1::text) = 'ถูกแทนที่โดยฉบับที่ 2', 'agreement detail exposes cancel_reason');

  perform pg_temp.expect_error(format('select public.sales_accept_quotation(%L,%s,%L,gen_random_uuid())', v_r1, pg_temp.case_version(),
    '98300000-0000-4000-a000-000000000001/agreement/98400000-0000-4000-a000-000000000001.pdf'), '22023', 'quotation_not_offered');

  -- Replaying the same request id returns the stored result: no rev 3, rev 2 untouched, rev 1 not cancelled twice.
  perform public.sales_issue_quotation('98300000-0000-4000-a000-000000000001', v_cv, pg_temp.input(), v_req);
  perform pg_temp.ok((select count(*) from private.sales_documents where case_id = '98300000-0000-4000-a000-000000000001' and kind = 'quotation') = 2,
    'replay created no extra revision');
  perform pg_temp.ok((pg_temp.doc(1)).version = v_v1 + 1 and (pg_temp.doc(2)).state = 'offered', 'replay changed nothing');

  perform public.sales_accept_quotation(v_r2, pg_temp.case_version(),
    '98300000-0000-4000-a000-000000000001/agreement/98400000-0000-4000-a000-000000000001.pdf', gen_random_uuid());
  perform pg_temp.ok((pg_temp.doc(2)).state = 'accepted', 'rev 2 accepted');

  v_r3 := pg_temp.issue();
  d := pg_temp.doc(2);
  perform pg_temp.ok(d.state = 'accepted' and d.cancelled_at is null, 'accepted rev 2 untouched by rev 3');
  perform pg_temp.ok((pg_temp.doc(3)).state = 'offered', 'rev 3 is offered');
  raise notice 'PASS: quotation supersede';
end $$;

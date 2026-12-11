-- ADR 0083 / #131 phase 1: web enquiries inbox. Run against the local database with synthetic fixtures. Every write is rolled back.
-- Run after: supabase migration up --local
\set ON_ERROR_STOP on
begin;

-- Run one statement as a role (and user) and return its text result, or 'ERR:<sqlstate>:<message>'.
create function pg_temp.as_user(p_role text, p_uid uuid, p_sql text) returns text language plpgsql as $$
declare v_out text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true);
  execute format('set local role %I', p_role);
  begin
    execute p_sql into v_out;
  exception when others then
    v_out := 'ERR:' || sqlstate || ':' || sqlerrm;
  end;
  execute 'reset role';
  return v_out;
end $$;

create function pg_temp.expect(p_got text, p_state text, p_msg text default null) returns void language plpgsql as $$
begin
  if p_got is null or p_got not like 'ERR:' || p_state || ':%' or (p_msg is not null and p_got <> 'ERR:' || p_state || ':' || p_msg) then
    raise exception 'expected % %, got %', p_state, p_msg, p_got;
  end if;
end $$;

-- Submit as anon with the gate; everything except the gate, phone and request id has a valid default.
create function pg_temp.submit(p_gate text, p_phone text, p_req uuid, p_ip text default null, p_model text default '',
  p_message text default '', p_version text default private.web_privacy_notice_current_version(), p_brand text default 'BAAN_KUNAPAP',
  p_name text default 'ทดสอบ เว็บ', p_line text default '') returns text language sql as $$
  select pg_temp.as_user('anon', null, format('select public.web_submit_enquiry(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L)::text',
    p_gate, p_brand, p_name, p_phone, p_line, p_model, p_message, p_version, p_ip, p_req))
$$;

-- An enquiry row written directly (fixture for states the RPCs cannot reach, such as old timestamps).
create function pg_temp.mk(p_phone text, p_submitted timestamptz default clock_timestamp(), p_ip text default null) returns uuid language sql as $$
  insert into private.web_enquiries (brand, full_name, phone, phone_digits, notice_version, notice_hash, notice_snapshot, submitted_at, ip_hash, request_id)
  select 'BAAN_KUNAPAP', 'Fixture web', p_phone, private.web_phone_digits(p_phone), n->>'version',
    encode(sha256(convert_to(n::text, 'UTF8')), 'hex'), n, p_submitted, p_ip, gen_random_uuid()
  from (select private.web_privacy_notice('BAAN_KUNAPAP', private.web_privacy_notice_current_version()) n) x
  returning id
$$;

do $$
declare
  v_exec uuid := gen_random_uuid();
  v_a uuid := gen_random_uuid();
  v_b uuid := gen_random_uuid();
  v_off uuid := gen_random_uuid();
  v_run text := lpad((random() * 9999)::int::text, 4, '0');
  v_gate text := 'fixture-gate-' || gen_random_uuid();
  v_pub text := 'WEPUB' || v_run;
  v_draft text := 'WEDRF' || v_run;
  v_pub_id uuid := gen_random_uuid();
  v_draft_id uuid := gen_random_uuid();
  v_n int;
  v_req uuid;
  v_e uuid;
  v_e2 uuid;
  v_row private.web_enquiries;
  v_json jsonb;
  v_lead jsonb;
  v_lead2 jsonb;
  v_ev public.lead_privacy_events;
  v_contact jsonb;
  v_phone text;
  v_out text;
  v_ver bigint;
begin
  insert into auth.users(id) select x from unnest(array[v_exec, v_a, v_b, v_off]) x;
  insert into public.staff(id, full_name, role, is_active) values
    (v_exec, 'Fixture executive', 'executive', true), (v_a, 'Fixture sale A', 'sale', true),
    (v_b, 'Fixture sale B', 'sale', true), (v_off, 'Fixture sale off', 'sale', false)
    on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
  insert into private.web_enquiry_gate(hash) values (encode(extensions.digest(v_gate, 'sha256'), 'hex'));
  insert into private.sales_house_models(id, brand, code, name, created_by, is_active) values
    (v_pub_id, 'BAAN_KUNAPAP', v_pub, 'Fixture published', v_exec, true), (v_draft_id, 'BAAN_KUNAPAP', v_draft, 'Fixture draft', v_exec, true);
  insert into private.sales_web_house_models(house_model_id, status, updated_by) values
    (v_pub_id, 'published', v_exec), (v_draft_id, 'draft', v_exec);

  -- ---- Privileges: anon reaches the submit RPC only; the tables are closed to every API role.
  if not has_function_privilege('anon', 'public.web_submit_enquiry(text,text,text,text,text,text,text,text,text,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.web_enquiry_list(boolean)', 'EXECUTE')
    or has_function_privilege('anon', 'public.web_enquiry_convert(uuid,bigint,jsonb,uuid,uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.web_enquiry_convert(uuid,bigint,jsonb,uuid,uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'private.web_privacy_notice(text,text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'private.walkin_insert_lead(public.staff,uuid,text,jsonb,jsonb,uuid,text,jsonb,text,boolean)', 'EXECUTE')
    or has_function_privilege('authenticated', 'private.web_enquiry_json(uuid)', 'EXECUTE') then
    raise exception 'function grants are wrong';
  end if;
  foreach v_out in array array['anon', 'authenticated'] loop
    perform pg_temp.expect(pg_temp.as_user(v_out, v_a, 'select count(*)::text from private.web_enquiries'), '42501');
    perform pg_temp.expect(pg_temp.as_user(v_out, v_a, 'select count(*)::text from private.web_enquiry_gate'), '42501');
  end loop;
  perform pg_temp.expect(pg_temp.as_user('anon', null, 'select public.web_enquiry_list(false)::text'), '42501');
  if (select relrowsecurity from pg_class where oid = 'private.web_enquiries'::regclass) is not true then raise exception 'RLS is off'; end if;

  -- ---- Gate: missing, empty, wrong -> refused and nothing stored.
  perform pg_temp.expect(pg_temp.submit(null, '0812345678', gen_random_uuid()), '42501', 'access_denied');
  perform pg_temp.expect(pg_temp.submit('', '0812345678', gen_random_uuid()), '42501', 'access_denied');
  perform pg_temp.expect(pg_temp.submit('wrong-gate', '0812345678', gen_random_uuid()), '42501', 'access_denied');
  if (select count(*) from private.web_enquiries) <> 0 then raise exception 'a refused call stored a row'; end if;

  -- ---- Valid submit; replay; conflict.
  v_req := gen_random_uuid();
  v_phone := '081-234-5678';
  if pg_temp.submit(v_gate, v_phone, v_req, 'iphash-1', lower(v_pub), 'สนใจแบบนี้', p_line => 'line.me') is distinct from '{"ok": true}' then
    raise exception 'valid submit did not return {ok:true}';
  end if;
  select * into strict v_row from private.web_enquiries where request_id = v_req;
  if v_row.brand <> 'BAAN_KUNAPAP' or v_row.full_name <> 'ทดสอบ เว็บ' or v_row.phone <> v_phone or v_row.phone_digits <> '0812345678'
    or v_row.line_id <> 'line.me' or v_row.model_code <> v_pub or v_row.message <> 'สนใจแบบนี้' or v_row.status <> 'new'
    or v_row.ip_hash <> 'iphash-1' or v_row.version <> 1 or v_row.handler_id is not null or v_row.lead_id is not null
    or v_row.notice_version <> private.web_privacy_notice_current_version() or v_row.notice_snapshot->>'version' <> v_row.notice_version
    or v_row.notice_snapshot->'choices' ? 'followup_requested' is not true or v_row.notice_snapshot->'choices' ? 'notice_presented' is not true
    or v_row.notice_hash <> encode(sha256(convert_to(v_row.notice_snapshot::text, 'UTF8')), 'hex') then
    raise exception 'stored enquiry is wrong: %', to_jsonb(v_row) - 'notice_snapshot';
  end if;
  v_out := pg_temp.submit(v_gate, v_phone, v_req, 'iphash-1', lower(v_pub), 'สนใจแบบนี้', p_line => 'line.me');
  if v_out is distinct from '{"ok": true}' or (select count(*) from private.web_enquiries) <> 1 then
    raise exception 'replay of the same request id did not return the same result';
  end if;
  perform pg_temp.expect(pg_temp.submit(v_gate, v_phone, v_req, 'iphash-1', lower(v_pub), 'ข้อความอื่น', p_line => 'line.me'), '22023', 'request_conflict');

  -- ---- Field validation and notice/brand/model rules.
  perform pg_temp.expect(pg_temp.submit(v_gate, '081-234-5678', gen_random_uuid(), p_brand => 'TARAVILLE'), '22023', 'invalid_input');
  perform pg_temp.expect(pg_temp.submit(v_gate, '081-234-5678', gen_random_uuid(), p_version => 'walkin-live-2026-10-30.1'), '22023', 'notice_version_not_accepted');
  -- The placeholder notice must never be accepted again, and the current one must be real text.
  perform pg_temp.expect(pg_temp.submit(v_gate, '081-234-5678', gen_random_uuid(), p_version => 'web-draft-2026-12-09.1'), '22023', 'notice_version_not_accepted');
  if public.web_privacy_notice_current('BAAN_KUNAPAP')::text ~ 'PLACEHOLDER|ชั่วคราว' then raise exception 'current web notice is still the placeholder'; end if;
  perform pg_temp.expect(pg_temp.submit(v_gate, '12ab', gen_random_uuid()), '22023', 'invalid_contact');
  perform pg_temp.expect(pg_temp.submit(v_gate, '+66 8', gen_random_uuid()), '22023', 'invalid_contact');
  perform pg_temp.expect(pg_temp.submit(v_gate, '0812345678', gen_random_uuid(), p_name => ' '), '22023', 'invalid_contact');
  perform pg_temp.expect(pg_temp.submit(v_gate, '0812345678', gen_random_uuid(), p_name => repeat('x', 201)), '22023', 'invalid_contact');
  perform pg_temp.expect(pg_temp.submit(v_gate, '0812345678', gen_random_uuid(), p_line => repeat('x', 101)), '22023', 'invalid_contact');
  perform pg_temp.expect(pg_temp.submit(v_gate, '0812345678', gen_random_uuid(), p_message => repeat('x', 501)), '22023', 'invalid_message');
  perform pg_temp.expect(pg_temp.submit(v_gate, '0812345678', gen_random_uuid(), p_model => v_draft), '22023', 'invalid_model');
  perform pg_temp.expect(pg_temp.submit(v_gate, '0812345678', gen_random_uuid(), p_model => 'NOPE' || v_run), '22023', 'invalid_model');
  update private.sales_house_models set is_active = false where id = v_pub_id;
  perform pg_temp.expect(pg_temp.submit(v_gate, '0812345678', gen_random_uuid(), p_model => v_pub), '22023', 'invalid_model');
  update private.sales_house_models set is_active = true where id = v_pub_id;
  update private.sales_web_house_models set status = 'hidden' where house_model_id = v_pub_id;
  perform pg_temp.expect(pg_temp.submit(v_gate, '0812345678', gen_random_uuid(), p_model => v_pub), '22023', 'invalid_model');
  update private.sales_web_house_models set status = 'published' where house_model_id = v_pub_id;
  if pg_temp.submit(v_gate, '0899999999', gen_random_uuid(), p_model => v_pub, p_message => repeat('ก', 500)) is distinct from '{"ok": true}' then
    raise exception 'a 500-character message with a published model was refused';
  end if;
  if (select count(*) from private.web_enquiries) <> 2 then raise exception 'refused submissions stored rows'; end if;

  -- ---- Rate limit per phone: differently formatted spellings of one number share the budget of 3 per 24 h.
  delete from private.web_enquiries;
  v_req := gen_random_uuid();
  if pg_temp.submit(v_gate, '089-000-1234', gen_random_uuid()) is distinct from '{"ok": true}'
    or pg_temp.submit(v_gate, '+66890001234', gen_random_uuid()) is distinct from '{"ok": true}'
    or pg_temp.submit(v_gate, '0890001234', v_req) is distinct from '{"ok": true}' then
    raise exception 'first three submissions of one number were refused';
  end if;
  perform pg_temp.expect(pg_temp.submit(v_gate, '+66 89 000 1234', gen_random_uuid()), 'PT429', 'web_enquiry_rate_limited');
  if pg_temp.submit(v_gate, '0890001234', v_req) is distinct from '{"ok": true}' then raise exception 'replay was rate limited'; end if;
  if pg_temp.submit(v_gate, '0890001235', gen_random_uuid()) is distinct from '{"ok": true}' then raise exception 'another number was limited'; end if;
  update private.web_enquiries set submitted_at = submitted_at - interval '25 hours' where phone_digits = '0890001234';
  if pg_temp.submit(v_gate, '0890001234', gen_random_uuid()) is distinct from '{"ok": true}' then raise exception 'old submissions still count after 24 h'; end if;

  -- ---- Rate limit per ip hash: 10 per hour across different phones.
  delete from private.web_enquiries;
  for v_n in 1..10 loop
    if pg_temp.submit(v_gate, '08' || lpad((10000000 + v_n)::text, 8, '0'), gen_random_uuid(), 'iphash-A') is distinct from '{"ok": true}' then
      raise exception 'submission % from one ip hash was refused', v_n;
    end if;
  end loop;
  perform pg_temp.expect(pg_temp.submit(v_gate, '0870000001', gen_random_uuid(), 'iphash-A'), 'PT429', 'web_enquiry_rate_limited');
  if pg_temp.submit(v_gate, '0870000002', gen_random_uuid(), 'iphash-B') is distinct from '{"ok": true}' then raise exception 'another ip hash was limited'; end if;

  -- ---- ip_hash older than one hour is cleared on the next call; younger ones stay.
  delete from private.web_enquiries;
  v_e := pg_temp.mk('0811111111', clock_timestamp() - interval '2 hours', 'old-hash');
  v_e2 := pg_temp.mk('0822222222', clock_timestamp() - interval '30 minutes', 'young-hash');
  if pg_temp.submit(v_gate, '0833333333', gen_random_uuid()) is distinct from '{"ok": true}' then raise exception 'submit failed'; end if;
  if (select ip_hash from private.web_enquiries where id = v_e) is not null or (select ip_hash from private.web_enquiries where id = v_e2) <> 'young-hash' then
    raise exception 'ip_hash retention is wrong';
  end if;

  -- ---- Staff access: only active sale/executive.
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_off, 'select public.web_enquiry_list(false)::text'), '42501');
  perform pg_temp.expect(pg_temp.as_user('authenticated', gen_random_uuid(), 'select public.web_enquiry_list(false)::text'), '42501');

  -- ---- Claim: A claims, B is refused, A replays; a stale version is refused.
  delete from private.web_enquiries;
  v_e := pg_temp.mk('0844444444');
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_a, format('select public.web_enquiry_claim(%L, 7)::text', v_e)), 'PT409', 'stale_enquiry');
  v_json := pg_temp.as_user('authenticated', v_a, format('select public.web_enquiry_claim(%L, 1)::text', v_e))::jsonb;
  if v_json->>'status' <> 'claimed' or v_json->>'handler_id' <> v_a::text or v_json->>'handler_name' <> 'Fixture sale A' or (v_json->>'version')::int <> 2 then
    raise exception 'claim result wrong: %', v_json;
  end if;
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_b, format('select public.web_enquiry_claim(%L, 1)::text', v_e)), 'PT409', 'already_claimed');
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_b, format('select public.web_enquiry_claim(%L, 2)::text', v_e)), 'PT409', 'already_claimed');
  if pg_temp.as_user('authenticated', v_a, format('select public.web_enquiry_claim(%L, 1)::text', v_e))::jsonb->>'handler_id' <> v_a::text then
    raise exception 'claim replay by the handler failed';
  end if;

  -- ---- Reassign: executive only; target must be an active staff member.
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_a, format('select public.web_enquiry_reassign(%L, 2, %L)::text', v_e, v_b)), '42501', 'access_denied');
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_exec, format('select public.web_enquiry_reassign(%L, 2, %L)::text', v_e, v_off)), '22023', 'invalid_handler');
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_exec, format('select public.web_enquiry_reassign(%L, 1, %L)::text', v_e, v_b)), 'PT409', 'stale_enquiry');
  v_json := pg_temp.as_user('authenticated', v_exec, format('select public.web_enquiry_reassign(%L, 2, %L)::text', v_e, v_b))::jsonb;
  if v_json->>'handler_id' <> v_b::text or v_json->>'status' <> 'claimed' or (v_json->>'version')::int <> 3 then raise exception 'reassign result wrong: %', v_json; end if;

  -- ---- Delete: new/claimed only, by the handler or an executive.
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_a, format('select public.web_enquiry_delete(%L, 3)::text', v_e)), '42501', 'access_denied');
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_b, format('select public.web_enquiry_delete(%L, 2)::text', v_e)), 'PT409', 'stale_enquiry');
  v_out := pg_temp.as_user('authenticated', v_b, format('select public.web_enquiry_delete(%L, 3)::text', v_e));
  if v_out is distinct from '{"ok": true}' or exists (select 1 from private.web_enquiries where id = v_e) then
    raise exception 'handler could not delete a claimed enquiry: %', v_out;
  end if;
  v_e := pg_temp.mk('0855555555');
  v_out := pg_temp.as_user('authenticated', v_exec, format('select public.web_enquiry_delete(%L, 1)::text', v_e));
  if v_out is distinct from '{"ok": true}' or exists (select 1 from private.web_enquiries where id = v_e) then
    raise exception 'executive could not delete a new enquiry';
  end if;
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_exec, format('select public.web_enquiry_delete(%L, 1)::text', gen_random_uuid())), '22023', 'enquiry_not_found');

  -- ---- Convert. Enquiry handled by B; message/model stay on the enquiry.
  v_phone := '+66890001234';
  v_e := pg_temp.mk(v_phone, clock_timestamp(), 'ip-to-clear');
  v_contact := jsonb_build_object('first_name', 'ลูกค้า', 'last_name', 'เว็บ', 'phone', '089-000-1234', 'line_id', 'cust.line');
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_a, format('select to_jsonb(public.web_enquiry_convert(%L, 1, %L, %L, %L))::text', v_e, v_contact, v_a, gen_random_uuid())), '42501', 'access_denied');
  perform pg_temp.as_user('authenticated', v_b, format('select public.web_enquiry_claim(%L, 1)::text', v_e));
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_a, format('select to_jsonb(public.web_enquiry_convert(%L, 2, %L, %L, %L))::text', v_e, v_contact, v_a, gen_random_uuid())), '42501', 'access_denied');
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_b, format('select to_jsonb(public.web_enquiry_convert(%L, 2, %L, %L, %L))::text', v_e, v_contact, v_a, gen_random_uuid())), '42501', 'access_denied');
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_exec, format('select to_jsonb(public.web_enquiry_convert(%L, 2, %L, %L, %L))::text', v_e, v_contact, v_exec, gen_random_uuid())), '22023', 'invalid_owner');
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_b, format('select to_jsonb(public.web_enquiry_convert(%L, 1, %L, %L, %L))::text', v_e, v_contact, v_b, gen_random_uuid())), 'PT409', 'stale_enquiry');

  -- duplicate hint before converting: an existing Lead with the same number written another way
  v_lead2 := pg_temp.as_user('authenticated', v_exec, format($q$select to_jsonb(public.walkin_create_lead_with_privacy(%L, 'BAAN_KUNAPAP', %L, '{}', %L, %L, true, true, false))::text$q$,
    gen_random_uuid(), '{"first_name":"Existing","last_name":"Customer","phone":"089-000-1234"}'::jsonb, v_a, private.walkin_privacy_notice('BAAN_KUNAPAP')->>'version'))::jsonb;
  v_json := pg_temp.as_user('authenticated', v_a, 'select public.web_enquiry_list(false)::text')::jsonb;
  if v_json->'items'->0->'duplicate'->>'lead_id' is distinct from v_lead2->>'id'
    or v_json->'items'->0->'duplicate'->>'name' <> 'Existing Customer' or v_json->'items'->0->'duplicate'->>'owner_name' <> 'Fixture sale A' then
    raise exception 'duplicate hint wrong: %', v_json;
  end if;

  v_req := gen_random_uuid();
  v_lead := pg_temp.as_user('authenticated', v_b, format('select to_jsonb(public.web_enquiry_convert(%L, 2, %L, %L, %L))::text', v_e, v_contact, v_b, v_req))::jsonb;
  if v_lead->>'owner_id' <> v_b::text or v_lead->>'created_by' <> v_b::text or v_lead->>'brand' <> 'BAAN_KUNAPAP' or v_lead->>'privacy_mode' <> 'real'
    or v_lead->>'phone' <> '089-000-1234' or v_lead->'survey'->>'sales_staff' <> 'Fixture sale B' or v_lead->>'last_contact_at' is null then
    raise exception 'converted Lead wrong: %', v_lead;
  end if;
  select * into strict v_row from private.web_enquiries where id = v_e;
  select * into strict v_ev from public.lead_privacy_events where lead_id = (v_lead->>'id')::uuid;
  if v_row.status <> 'converted' or v_row.lead_id <> (v_lead->>'id')::uuid or v_row.ip_hash is not null or v_row.closed_by <> v_b or v_row.closed_at is null or v_row.version <> 3 then
    raise exception 'enquiry after convert wrong: %', to_jsonb(v_row) - 'notice_snapshot';
  end if;
  if v_ev.kind <> 'initial' or v_ev.actor_id <> v_b or v_ev.request_id <> v_req or v_ev.survey_consent is not false or v_ev.notice_presented is not true
    or v_ev.followup_requested is not true or v_ev.notice_version <> v_row.notice_version or v_ev.notice_hash <> v_row.notice_hash
    or v_ev.notice_snapshot <> v_row.notice_snapshot then
    raise exception 'initial privacy event does not copy the enquiry: %', to_jsonb(v_ev) - 'notice_snapshot';
  end if;
  -- replay returns the same Lead; a closed enquiry cannot be converted again, deleted or claimed
  v_json := pg_temp.as_user('authenticated', v_b, format('select to_jsonb(public.web_enquiry_convert(%L, 2, %L, %L, %L))::text', v_e, v_contact, v_b, v_req))::jsonb;
  if v_json->>'id' <> v_lead->>'id' or (select count(*) from public.leads where phone = '089-000-1234' and owner_id = v_b) <> 1 then
    raise exception 'convert replay did not return the same Lead';
  end if;
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_b, format('select to_jsonb(public.web_enquiry_convert(%L, 2, %L, %L, %L))::text', v_e, v_contact, v_b, gen_random_uuid())), 'PT409', 'enquiry_closed');
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_exec, format('select public.web_enquiry_delete(%L, 4)::text', v_e)), 'PT409', 'enquiry_closed');
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_exec, format('select public.web_enquiry_reassign(%L, 4, %L)::text', v_e, v_a)), 'PT409', 'enquiry_closed');
  if not exists (select 1 from private.web_enquiries where id = v_e) then raise exception 'delete removed a converted enquiry'; end if;

  -- executive converts an enquiry handled by someone else, owner = a sale
  v_e2 := pg_temp.mk('0866666666');
  perform pg_temp.as_user('authenticated', v_b, format('select public.web_enquiry_claim(%L, 1)::text', v_e2));
  v_lead2 := pg_temp.as_user('authenticated', v_exec, format('select to_jsonb(public.web_enquiry_convert(%L, 2, %L, %L, %L))::text', v_e2,
    '{"first_name":"Exec","last_name":"Converted","phone":"0866666666"}'::jsonb, v_a, gen_random_uuid()))::jsonb;
  if v_lead2->>'owner_id' <> v_a::text or v_lead2->>'created_by' <> v_exec::text
    or (select actor_id from public.lead_privacy_events where lead_id = (v_lead2->>'id')::uuid) <> v_exec then
    raise exception 'executive convert wrong: %', v_lead2;
  end if;
  -- an invalid contact is refused by the walk-in rules and leaves the enquiry open
  v_e2 := pg_temp.mk('0877777777');
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_exec, format('select to_jsonb(public.web_enquiry_convert(%L, 1, %L, %L, %L))::text', v_e2,
    '{"first_name":"","phone":"0877777777"}'::jsonb, v_a, gen_random_uuid())), '22023', 'invalid_contact');
  if (select status from private.web_enquiries where id = v_e2) <> 'new' then raise exception 'a refused convert changed the enquiry'; end if;

  -- ---- Close as duplicate: links the Lead, clears ip_hash; only the handler or an executive.
  v_e2 := pg_temp.mk('0888888888', clock_timestamp(), 'dup-ip');
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_a, format('select public.web_enquiry_close_duplicate(%L, 1, %L)::text', v_e2, v_lead->>'id')), '42501', 'access_denied');
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_exec, format('select public.web_enquiry_close_duplicate(%L, 1, %L)::text', v_e2, gen_random_uuid())), '22023', 'invalid_lead');
  v_json := pg_temp.as_user('authenticated', v_exec, format('select public.web_enquiry_close_duplicate(%L, 1, %L)::text', v_e2, v_lead->>'id'))::jsonb;
  select * into strict v_row from private.web_enquiries where id = v_e2;
  if v_json->>'status' <> 'duplicate' or v_row.lead_id <> (v_lead->>'id')::uuid or v_row.ip_hash is not null or v_row.closed_by <> v_exec then
    raise exception 'close_duplicate wrong: %', v_json;
  end if;

  -- ---- Removing a converted/duplicate Lead removes its enquiries (cascade), nothing else.
  v_ver := (select version from public.leads where id = (v_lead->>'id')::uuid);
  perform private.walkin_remove_lead((v_lead->>'id')::uuid, v_ver, 'fixture case 001');
  if exists (select 1 from private.web_enquiries where id in (v_e, v_e2)) then raise exception 'enquiries survived the removal of their Lead'; end if;
  if not exists (select 1 from private.web_enquiries where status = 'converted') then raise exception 'cascade removed an unrelated enquiry'; end if;

  -- ---- List: what staff see. No ip_hash / notice_snapshot, stale flag, new_count, closed rows hidden by default.
  delete from private.web_enquiries;
  v_e := pg_temp.mk('0811000001', clock_timestamp() - interval '31 days', 'listed-ip');   -- new, over 30 days
  v_e2 := pg_temp.mk('0811000002', clock_timestamp() - interval '40 days');                 -- claimed 5 days ago
  update private.web_enquiries set status = 'claimed', handler_id = v_a, claimed_at = clock_timestamp() - interval '5 days' where id = v_e2;
  perform pg_temp.mk('0811000003');                                                          -- new, fresh
  perform pg_temp.mk('0811000004', clock_timestamp() - interval '29 days');                  -- new, under 30 days
  insert into private.web_enquiries (brand, full_name, phone, phone_digits, notice_version, notice_hash, notice_snapshot, request_id, status, lead_id)
    select 'BAAN_KUNAPAP', 'Closed one', '0811000005', '0811000005', notice_version, notice_hash, notice_snapshot, gen_random_uuid(), 'duplicate', (v_lead2->>'id')::uuid
    from private.web_enquiries limit 1;
  v_json := pg_temp.as_user('authenticated', v_a, 'select public.web_enquiry_list(false)::text')::jsonb;
  if (v_json->>'new_count')::int <> 3 or jsonb_array_length(v_json->'items') <> 4 then raise exception 'list counts wrong: new_count %, items %', v_json->>'new_count', jsonb_array_length(v_json->'items'); end if;
  if v_json::text ~ 'ip_hash|notice_snapshot|listed-ip|ip-to-clear' then raise exception 'list leaks ip_hash or the notice snapshot'; end if;
  if (select jsonb_agg(i->>'phone' order by i->>'phone') from jsonb_array_elements(v_json->'items') i where (i->>'is_stale')::boolean) is distinct from '["0811000001"]'::jsonb then
    raise exception 'stale flag wrong: %', v_json;
  end if;
  if jsonb_array_length(pg_temp.as_user('authenticated', v_a, 'select public.web_enquiry_list(true)::text')::jsonb->'items') <> 5 then
    raise exception 'include_closed did not add the closed row';
  end if;

  raise notice 'PASS: web enquiries (gate, submit, replay, validation, rate limits, ip retention, claim, reassign, delete, convert, duplicate, cascade, list)';
end $$;
rollback;

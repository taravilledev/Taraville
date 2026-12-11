-- ADR 0083 / #131 phase 3: inbox read RPCs (new count, enquiry for a Lead). Run against the local database with synthetic fixtures. Every write is rolled back.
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
  v_off uuid := gen_random_uuid();
  v_before int;
  v_e uuid;
  v_e2 uuid;
  v_e3 uuid;
  v_lead jsonb;
  v_got jsonb;
  v_contact jsonb := jsonb_build_object('first_name', 'ลูกค้า', 'last_name', 'เว็บ', 'phone', '089-000-1234', 'line_id', 'cust.line');
begin
  insert into auth.users(id) select x from unnest(array[v_exec, v_a, v_off]) x;
  insert into public.staff(id, full_name, role, is_active) values
    (v_exec, 'Fixture executive', 'executive', true), (v_a, 'Fixture sale A', 'sale', true), (v_off, 'Fixture sale off', 'sale', false)
    on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;

  -- ---- Grants and actor rule: anon and an inactive staff member are refused; staff may call.
  if has_function_privilege('anon', 'public.web_enquiry_new_count()', 'EXECUTE') or has_function_privilege('anon', 'public.web_enquiry_for_lead(uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.web_enquiry_new_count()', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.web_enquiry_for_lead(uuid)', 'EXECUTE') then
    raise exception 'function grants are wrong';
  end if;
  perform pg_temp.expect(pg_temp.as_user('anon', null, 'select public.web_enquiry_new_count()::text'), '42501');
  perform pg_temp.expect(pg_temp.as_user('anon', null, format('select public.web_enquiry_for_lead(%L)::text', gen_random_uuid())), '42501');
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_off, 'select public.web_enquiry_new_count()::text'), '42501', 'access_denied');
  perform pg_temp.expect(pg_temp.as_user('authenticated', v_off, format('select public.web_enquiry_for_lead(%L)::text', gen_random_uuid())), '42501', 'access_denied');

  -- ---- Count: only status = new, and it equals new_count of the list.
  v_before := pg_temp.as_user('authenticated', v_a, 'select public.web_enquiry_new_count()::text')::int;
  v_e := pg_temp.mk('0890001234');
  v_e2 := pg_temp.mk('0811000002');
  v_e3 := pg_temp.mk('0811000003');
  if pg_temp.as_user('authenticated', v_a, 'select public.web_enquiry_new_count()::text')::int <> v_before + 3 then raise exception 'count did not grow by 3'; end if;
  perform pg_temp.as_user('authenticated', v_a, format('select public.web_enquiry_claim(%L, 1)::text', v_e2));
  if pg_temp.as_user('authenticated', v_a, 'select public.web_enquiry_new_count()::text')::int <> v_before + 2 then raise exception 'a claimed enquiry is still counted'; end if;
  if pg_temp.as_user('authenticated', v_a, 'select public.web_enquiry_new_count()::text')
    is distinct from pg_temp.as_user('authenticated', v_a, 'select (public.web_enquiry_list(false)->>''new_count'')') then raise exception 'count differs from the list new_count'; end if;

  -- ---- for_lead: null for an unrelated Lead, the enquiry for a converted and for a duplicate-closed one.
  if pg_temp.as_user('authenticated', v_a, format('select coalesce(public.web_enquiry_for_lead(%L)::text, ''none'')', gen_random_uuid())) <> 'none' then
    raise exception 'for_lead should be null for a Lead with no enquiry';
  end if;
  v_lead := pg_temp.as_user('authenticated', v_exec, format('select to_jsonb(public.web_enquiry_convert(%L, 1, %L, %L, %L))::text', v_e, v_contact, v_a, gen_random_uuid()))::jsonb;
  v_got := pg_temp.as_user('authenticated', v_a, format('select public.web_enquiry_for_lead(%L)::text', v_lead->>'id'))::jsonb;
  if v_got->>'status' <> 'converted' or v_got->>'message' is null or v_got ? 'ip_hash' or v_got ? 'notice_snapshot'
    or (v_got->>'submitted_at') is null or not v_got ? 'model_code' then raise exception 'for_lead (converted) wrong: %', v_got; end if;
  perform pg_temp.as_user('authenticated', v_exec, format('select public.web_enquiry_close_duplicate(%L, 1, %L)::text', v_e3, v_lead->>'id'));
  v_got := pg_temp.as_user('authenticated', v_a, format('select public.web_enquiry_for_lead(%L)::text', v_lead->>'id'))::jsonb;
  if v_got->>'status' <> 'converted' then raise exception 'converted must win over a duplicate: %', v_got; end if;
  -- Only a duplicate link: shown with status duplicate.
  perform pg_temp.as_user('authenticated', v_exec, format('select public.web_enquiry_close_duplicate(%L, 2, %L)::text', v_e2, v_lead->>'id'));
  delete from private.web_enquiries where id = v_e;
  v_got := pg_temp.as_user('authenticated', v_a, format('select public.web_enquiry_for_lead(%L)::text', v_lead->>'id'))::jsonb;
  if v_got->>'status' <> 'duplicate' then raise exception 'duplicate link not shown: %', v_got; end if;

  -- PostgREST runs stable/immutable functions read-only, and walkin_lock_actor takes FOR SHARE locks.
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'web_enquiry%' and p.provolatile <> 'v') then
    raise exception 'a staff web_enquiry_* RPC is not volatile';
  end if;

  raise notice 'PASS: web enquiry inbox reads (grants, actor rule, new count, for_lead converted/duplicate/none)';
end $$;
rollback;

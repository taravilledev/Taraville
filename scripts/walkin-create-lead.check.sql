-- Walk-in Lead creation regression (kept green across the #131 insert-helper refactor).
-- Run against the local database with synthetic fixtures. Every write is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_exec uuid := gen_random_uuid();
  v_a uuid := gen_random_uuid();
  v_b uuid := gen_random_uuid();
  v_off uuid := gen_random_uuid();
  v_notice jsonb := private.walkin_privacy_notice('BAAN_KUNAPAP');
  v_version text := private.walkin_privacy_notice('BAAN_KUNAPAP')->>'version';
  v_phone text := '08' || lpad((random() * 99999999)::int::text, 8, '0');
  v_contact jsonb;
  v_req uuid := gen_random_uuid();
  v_lead public.leads;
  v_again public.leads;
  v_ev public.lead_privacy_events;
begin
  insert into auth.users(id) select x from unnest(array[v_exec, v_a, v_b, v_off]) x;
  insert into public.staff(id, full_name, role, is_active) values
    (v_exec, 'Fixture executive', 'executive', true), (v_a, 'Fixture sale A', 'sale', true),
    (v_b, 'Fixture sale B', 'sale', true), (v_off, 'Fixture sale off', 'sale', false)
    on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
  v_contact := jsonb_build_object('first_name', 'Fixture', 'last_name', 'Walkin', 'phone', v_phone);

  -- 1. a sale creates for themself
  perform set_config('request.jwt.claim.sub', v_a::text, true);
  execute 'set local role authenticated';
  v_lead := public.walkin_create_lead_with_privacy(v_req, 'BAAN_KUNAPAP', v_contact, '{}', v_a, v_version, true, true, false);
  execute 'reset role';
  if v_lead.owner_id <> v_a or v_lead.created_by <> v_a or v_lead.privacy_mode <> 'real' or v_lead.last_contact_at is null
    or v_lead.create_request_id <> v_req or v_lead.survey->>'sales_staff' is distinct from 'Fixture sale A'
    or v_lead.phone <> v_phone or v_lead.version <> 1 then
    raise exception 'sale self-create wrong: %', to_jsonb(v_lead);
  end if;
  select * into strict v_ev from public.lead_privacy_events where lead_id = v_lead.id;
  if v_ev.kind <> 'initial' or v_ev.actor_id <> v_a or v_ev.request_id <> v_req or v_ev.survey_consent is not false
    or v_ev.notice_presented is not true or v_ev.followup_requested is not true or v_ev.notice_version <> v_version
    or v_ev.notice_snapshot <> v_notice or v_ev.notice_hash <> encode(sha256(convert_to(v_notice::text, 'UTF8')), 'hex') then
    raise exception 'initial privacy event wrong: %', to_jsonb(v_ev);
  end if;

  -- 2. replay returns the same Lead, a changed payload conflicts, no second event
  perform set_config('request.jwt.claim.sub', v_a::text, true);
  execute 'set local role authenticated';
  v_again := public.walkin_create_lead_with_privacy(v_req, 'BAAN_KUNAPAP', v_contact, '{}', v_a, v_version, true, true, false);
  execute 'reset role';
  if v_again.id <> v_lead.id then raise exception 'replay created another Lead'; end if;
  if (select count(*) from public.lead_privacy_events where lead_id = v_lead.id) <> 1 then raise exception 'replay added an event'; end if;
  begin
    execute 'set local role authenticated';
    perform public.walkin_create_lead_with_privacy(v_req, 'BAAN_KUNAPAP', v_contact || '{"last_name":"Other"}', '{}', v_a, v_version, true, true, false);
    raise exception 'changed payload was accepted';
  exception when sqlstate '22023' then
    if sqlerrm <> 'request_conflict' then raise; end if;
  end;
  execute 'reset role';

  -- 3. a sale may not create for someone else
  perform set_config('request.jwt.claim.sub', v_a::text, true);
  begin
    execute 'set local role authenticated';
    perform public.walkin_create_lead_with_privacy(gen_random_uuid(), 'BAAN_KUNAPAP', v_contact, '{}', v_b, v_version, true, true, false);
    raise exception 'sale created for another owner';
  exception when sqlstate '42501' then null;
  end;
  execute 'reset role';

  -- 4. an executive creates for a sale; sales_staff is that owner
  perform set_config('request.jwt.claim.sub', v_exec::text, true);
  execute 'set local role authenticated';
  v_lead := public.walkin_create_lead_with_privacy(gen_random_uuid(), 'BAAN_KUNAPAP', v_contact, '{}', v_b, v_version, true, true, false);
  execute 'reset role';
  if v_lead.owner_id <> v_b or v_lead.created_by <> v_exec or v_lead.survey->>'sales_staff' <> 'Fixture sale B' then
    raise exception 'executive create wrong: %', to_jsonb(v_lead);
  end if;
  if (select actor_id from public.lead_privacy_events where lead_id = v_lead.id) <> v_exec then raise exception 'event actor is not the creator'; end if;

  -- 5. invalid owners: an executive, an inactive sale, an unknown id
  perform set_config('request.jwt.claim.sub', v_exec::text, true);
  foreach v_req in array array[v_exec, v_off, gen_random_uuid()] loop
    begin
      execute 'set local role authenticated';
      perform public.walkin_create_lead_with_privacy(gen_random_uuid(), 'BAAN_KUNAPAP', v_contact, '{}', v_req, v_version, true, true, false);
      raise exception 'invalid owner % was accepted', v_req;
    exception when sqlstate '22023' then
      if sqlerrm <> 'invalid_owner' then raise; end if;
    end;
    execute 'reset role';
  end loop;

  -- 6. privacy and survey guards
  begin
    execute 'set local role authenticated';
    perform public.walkin_create_lead_with_privacy(gen_random_uuid(), 'BAAN_KUNAPAP', v_contact, '{}', v_b, 'old-version', true, true, false);
    raise exception 'wrong notice version accepted';
  exception when sqlstate '22023' then
    if sqlerrm <> 'invalid_privacy_choice' then raise; end if;
  end;
  execute 'reset role';
  begin
    execute 'set local role authenticated';
    perform public.walkin_create_lead_with_privacy(gen_random_uuid(), 'BAAN_KUNAPAP', v_contact, '{"house_type":"บ้านเดี่ยว 2 ชั้น"}', v_b, v_version, true, true, false);
    raise exception 'survey without consent accepted';
  exception when sqlstate '22023' then
    if sqlerrm <> 'survey_consent_required' then raise; end if;
  end;
  execute 'reset role';
  if has_function_privilege('anon', 'public.walkin_create_lead_with_privacy(uuid,text,jsonb,jsonb,uuid,text,boolean,boolean,boolean)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.walkin_create_lead_with_privacy(uuid,text,jsonb,jsonb,uuid,text,boolean,boolean,boolean)', 'EXECUTE') then
    raise exception 'walk-in create grants changed';
  end if;
  raise notice 'PASS: walk-in create (sale self, executive for owner, replay, conflict, owner rules, privacy guards, grants)';
end $$;
rollback;

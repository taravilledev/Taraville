-- ADR 0083 / #131 phase 1: website enquiries land in a staff inbox before they become Leads.
-- Adds private.web_enquiries (+ gate table, phone helper, web notice), the anon RPC web_submit_enquiry and the staff RPCs
-- web_enquiry_list / claim / reassign / close_duplicate / delete / convert.
-- Latest bodies replaced: private.walkin_create_lead_with_privacy (from 20261122090000) now delegates its Lead insert and initial
-- privacy event to the new private.walkin_insert_lead, which web_enquiry_convert also calls. Signature, grants and behaviour are unchanged.
-- private.walkin_remove_lead is NOT replaced: web_enquiries.lead_id cascades, so removing a Lead removes its enquiry.
-- Not applied to any remote project. The gate table is empty on purpose: the gate hash is a go-live step (R0).
-- Rollback (local only; nothing else depends on these):
--   1. restore private.walkin_create_lead_with_privacy from 20261122090000_walkin_survey_sales_staff_is_owner.sql
--   2. drop function public.web_submit_enquiry(text,text,text,text,text,text,text,text,text,uuid),
--      public.web_enquiry_list(boolean), public.web_enquiry_claim(uuid,bigint), public.web_enquiry_reassign(uuid,bigint,uuid),
--      public.web_enquiry_close_duplicate(uuid,bigint,uuid), public.web_enquiry_delete(uuid,bigint),
--      public.web_enquiry_convert(uuid,bigint,jsonb,uuid,uuid), private.web_enquiry_json(uuid), private.walkin_insert_lead(...),
--      private.web_privacy_notice(text,text), private.web_phone_digits(text)
--   3. drop table private.web_enquiries, private.web_enquiry_gate
begin;

-- Digits only; a leading 66 becomes 0 (+66 89 000 1234 and 089-000-1234 are the same number).
create function private.web_phone_digits(p text) returns text
language sql immutable set search_path = '' as $$
  select case when d like '66%' then '0' || substr(d, 3) else d end
  from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x
$$;
revoke all on function private.web_phone_digits(text) from public, anon, authenticated;

create table private.web_enquiries (
  id uuid primary key default gen_random_uuid(),
  brand text not null check (brand in ('BAAN_KUNAPAP', 'TARAVILLE')),
  full_name text not null check (length(btrim(full_name)) between 1 and 200),
  phone text not null check (length(btrim(phone)) between 1 and 80),
  phone_digits text not null,
  line_id text not null default '' check (length(line_id) <= 100),
  model_code text not null default '',
  message text not null default '' check (length(message) <= 500),
  notice_version text not null,
  notice_hash text not null check (notice_hash ~ '^[0-9a-f]{64}$'),
  notice_snapshot jsonb not null check (jsonb_typeof(notice_snapshot) = 'object'),
  submitted_at timestamptz not null default clock_timestamp(),
  ip_hash text,
  status text not null default 'new' check (status in ('new', 'claimed', 'converted', 'duplicate')),
  handler_id uuid references public.staff(id),
  claimed_at timestamptz,
  closed_by uuid references public.staff(id),
  closed_at timestamptz,
  lead_id uuid references public.leads(id) on delete cascade,
  request_id uuid not null unique,
  version bigint not null default 1 check (version > 0),
  constraint web_enquiries_lead_iff_closed check ((lead_id is not null) = (status in ('converted', 'duplicate')))
);
create index web_enquiries_phone_idx on private.web_enquiries (phone_digits, submitted_at);
create index web_enquiries_ip_idx on private.web_enquiries (ip_hash, submitted_at) where ip_hash is not null;
create index web_enquiries_status_idx on private.web_enquiries (status, submitted_at desc);
create index web_enquiries_lead_idx on private.web_enquiries (lead_id) where lead_id is not null;
alter table private.web_enquiries enable row level security;
revoke all on table private.web_enquiries from public, anon, authenticated;

-- One row per environment: sha256 hex of the gate secret the site's Server Action sends.
create table private.web_enquiry_gate (hash text primary key check (hash ~ '^[0-9a-f]{64}$'), created_at timestamptz not null default now());
alter table private.web_enquiry_gate enable row level security;
revoke all on table private.web_enquiry_gate from public, anon, authenticated;

-- Web notice snapshots. Accepts the current and the previous version; null for any other version.
-- Phase 4 (go-live) replaces the placeholder below with the owner-approved text and moves this version to "previous".
create function private.web_privacy_notice(p_brand text, p_version text) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_notice jsonb;
  v_companies jsonb := '{"BAAN_KUNAPAP":"บริษัท บ้านคุณภาพ เพชรบูรณ์ จำกัด","TARAVILLE":"บริษัท ธารทอง พรอพเพอร์ตี้ แอนด์ คอนสตรัคชั่น จำกัด"}'::jsonb;
begin
  if p_brand is null or not v_companies ? p_brand then
    raise exception 'invalid_brand' using errcode = '22023';
  end if;
  if p_version = 'web-draft-2026-12-09.1' then
    v_notice := $notice${"version":"web-draft-2026-12-09.1","mode":"real","basis":"precontract_request","address":"555/24 หมู่ 2 ตำบลสะเดียง อำเภอเมืองเพชรบูรณ์ จังหวัดเพชรบูรณ์","contact":"taraville.dev@gmail.com","sections":[{"heading":"ข้อความชั่วคราว (PLACEHOLDER)","text":"นี่คือข้อความชั่วคราวสำหรับพัฒนาระบบเท่านั้น ยังไม่ผ่านการอนุมัติจากเจ้าของกิจการ ห้ามใช้กับลูกค้าจริงจนกว่าจะแทนที่ด้วยประกาศความเป็นส่วนตัวของเว็บไซต์ฉบับที่อนุมัติแล้ว"},{"heading":"ข้อมูลและวัตถุประสงค์ (PLACEHOLDER)","text":"ชื่อ เบอร์โทร และข้อมูลที่กรอกในแบบฟอร์มถูกใช้เพื่อให้เจ้าหน้าที่ติดต่อกลับตามที่ท่านขอเท่านั้น ข้อความนี้เป็นเพียงตัวอย่างโครงสร้าง"}],"choices":{"notice_presented":"ได้แสดงประกาศความเป็นส่วนตัวของเว็บไซต์ให้ผู้สนใจอ่านก่อนส่งข้อมูลแล้ว (ข้อความชั่วคราว)","followup_requested":"ผู้สนใจขอให้บริษัทติดต่อกลับเกี่ยวกับบ้านหรือบริการที่สอบถาม (ข้อความชั่วคราว)"}}$notice$::jsonb;
  end if;
  if v_notice is null then return null; end if;
  return v_notice || jsonb_build_object('brand', p_brand, 'company', v_companies->p_brand);
end
$$;
revoke all on function private.web_privacy_notice(text, text) from public, anon, authenticated;

-- Anonymous entry point. Executable by anon, but it needs the server-only gate secret (ADR 0083 §4); the real defence is the rate limit.
-- Returns only {"ok":true}; never row data.
create function public.web_submit_enquiry(
  p_gate text, p_brand text, p_full_name text, p_phone text, p_line_id text, p_model_code text,
  p_message text, p_notice_version text, p_ip_hash text, p_request_id uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(coalesce(p_full_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_line text := btrim(coalesce(p_line_id, ''));
  v_model text := btrim(coalesce(p_model_code, ''));
  v_message text := btrim(coalesce(p_message, ''));
  v_ip text := nullif(btrim(coalesce(p_ip_hash, '')), '');
  v_digits text := private.web_phone_digits(p_phone);
  v_notice jsonb;
  v_row private.web_enquiries;
  v_now timestamptz := clock_timestamp();
begin
  if p_gate is null or p_gate = '' or not exists (
    select 1 from private.web_enquiry_gate g where g.hash = encode(extensions.digest(p_gate, 'sha256'), 'hex')) then
    raise exception 'access_denied' using errcode = '42501';
  end if;
  if p_request_id is null or p_brand is distinct from 'BAAN_KUNAPAP' or length(coalesce(v_ip, '')) > 128 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if length(v_name) not between 1 and 200 or length(v_line) > 100
    or v_phone !~ '^[+]?(?:[0-9][ .-]*){6,14}[0-9]$' then   -- the walk-in BKP phone rule (private.walkin_check_bkp_phone)
    raise exception 'invalid_contact' using errcode = '22023';
  end if;
  if length(v_message) > 500 then raise exception 'invalid_message' using errcode = '22023'; end if;
  if v_model <> '' then   -- published BKP House Model only; store the canonical code
    select m.code into v_model from private.sales_house_models m
      join private.sales_web_house_models w on w.house_model_id = m.id
      where m.brand = p_brand and lower(m.code) = lower(v_model) and m.is_active and w.status = 'published';
    if not found then raise exception 'invalid_model' using errcode = '22023'; end if;
  end if;
  v_notice := private.web_privacy_notice(p_brand, p_notice_version);
  if v_notice is null then raise exception 'notice_version_not_accepted' using errcode = '22023'; end if;

  update private.web_enquiries set ip_hash = null where ip_hash is not null and submitted_at < v_now - interval '1 hour';

  -- Replay: same request id and same payload is the same result; a different payload conflicts.
  select * into v_row from private.web_enquiries where request_id = p_request_id;
  if not found then
    perform pg_advisory_xact_lock(hashtextextended('web_enquiry:phone:' || v_digits, 0));
    if (select count(*) from private.web_enquiries where phone_digits = v_digits and submitted_at > v_now - interval '24 hours') >= 3 then
      raise exception 'web_enquiry_rate_limited' using errcode = 'PT429';
    end if;
    if v_ip is not null then
      perform pg_advisory_xact_lock(hashtextextended('web_enquiry:ip:' || v_ip, 0));
      if (select count(*) from private.web_enquiries where ip_hash = v_ip and submitted_at > v_now - interval '1 hour') >= 10 then
        raise exception 'web_enquiry_rate_limited' using errcode = 'PT429';
      end if;
    end if;
    insert into private.web_enquiries (brand, full_name, phone, phone_digits, line_id, model_code, message,
      notice_version, notice_hash, notice_snapshot, submitted_at, ip_hash, request_id)
    values (p_brand, v_name, v_phone, v_digits, v_line, v_model, v_message, p_notice_version,
      encode(sha256(convert_to(v_notice::text, 'UTF8')), 'hex'), v_notice, v_now, v_ip, p_request_id)
    on conflict (request_id) do nothing returning * into v_row;
    if v_row.id is null then select * into v_row from private.web_enquiries where request_id = p_request_id; end if;
  end if;
  if (v_row.brand, v_row.full_name, v_row.phone, v_row.line_id, v_row.model_code, v_row.message, v_row.notice_version)
    is distinct from (p_brand, v_name, v_phone, v_line, v_model, v_message, p_notice_version) then
    raise exception 'request_conflict' using errcode = '22023';
  end if;
  return jsonb_build_object('ok', true);
end
$$;
revoke all on function public.web_submit_enquiry(text, text, text, text, text, text, text, text, text, uuid) from public;
grant execute on function public.web_submit_enquiry(text, text, text, text, text, text, text, text, text, uuid) to anon, authenticated;

-- The Lead insert and its initial privacy event, shared by walk-in create and web_enquiry_convert so the two paths cannot drift.
-- Everything here is the body that walkin_create_lead_with_privacy had after its notice-version check, unchanged:
-- owner rules, walkin_validate_input, survey.sales_staff = owner name, last_contact_at, privacy_mode 'real', request replay.
-- p_actor is the already locked actor (private.walkin_lock_actor); p_notice / p_notice_hash are the snapshot to record.
create function private.walkin_insert_lead(
  p_actor public.staff, p_request_id uuid, p_brand text, p_contact jsonb, p_survey jsonb, p_owner uuid,
  p_notice_version text, p_notice jsonb, p_notice_hash text, p_survey_consent boolean
) returns public.leads language plpgsql security definer set search_path = '' as $$
declare
  v_survey jsonb;
  v_lead public.leads;
  v_hash text;
  v_now timestamptz := clock_timestamp();
  v_new boolean := false;
begin
  if p_actor.role = 'sale' and p_owner <> p_actor.id then
    raise exception 'access_denied' using errcode = '42501';
  end if;
  perform private.walkin_validate_input(p_brand, p_contact, p_survey);
  if not p_survey_consent and (p_survey - 'sales_staff') <> '{}'::jsonb then
    raise exception 'survey_consent_required' using errcode = '22023';
  end if;
  v_survey := (p_survey - 'sales_staff') || jsonb_build_object('sales_staff', (select s.full_name from public.staff s where s.id = p_owner));
  v_hash := encode(sha256(convert_to(jsonb_build_object(
    'brand', p_brand, 'contact', p_contact, 'survey', v_survey, 'owner', p_owner,
    'notice', p_notice_version, 'survey_consent', p_survey_consent
  )::text, 'UTF8')), 'hex');
  select * into v_lead from public.leads where created_by = p_actor.id
    and create_request_id = p_request_id for update;
  if v_lead.id is null then
    if not exists (select 1 from public.staff where id = p_owner and is_active and role = 'sale') then
      raise exception 'invalid_owner' using errcode = '22023';
    end if;
    insert into public.leads (brand, name_title, first_name, last_name, phone, line_id,
      survey, owner_id, created_by, create_request_id, create_payload_hash, last_contact_at, privacy_mode)
    values (p_brand, coalesce(p_contact->>'name_title', ''), p_contact->>'first_name',
      coalesce(p_contact->>'last_name', ''), p_contact->>'phone', coalesce(p_contact->>'line_id', ''),
      v_survey, p_owner, p_actor.id, p_request_id, v_hash, v_now, 'real')
    on conflict (created_by, create_request_id) do nothing returning * into v_lead;
    v_new := v_lead.id is not null;
    if not v_new then
      select * into v_lead from public.leads where created_by = p_actor.id
        and create_request_id = p_request_id for update;
    end if;
  end if;
  if p_actor.role = 'sale' and v_lead.owner_id <> p_actor.id then
    raise exception 'access_denied' using errcode = '42501';
  end if;
  if v_new then
    insert into public.lead_privacy_events (lead_id, actor_id, request_id, kind, survey_consent, notice_presented, followup_requested,
      notice_version, notice_snapshot, notice_hash, recorded_at)
    values (v_lead.id, p_actor.id, p_request_id, 'initial', p_survey_consent, true, true,
      p_notice_version, p_notice, p_notice_hash, v_now);
  elsif not exists (select 1 from public.lead_privacy_events where lead_id = v_lead.id and kind = 'initial') then
    raise exception 'legacy_request_no_evidence' using errcode = '22023';
  end if;
  if v_lead.create_payload_hash <> v_hash then
    raise exception 'request_conflict' using errcode = '22023';
  end if;
  return v_lead;
end
$$;
revoke all on function private.walkin_insert_lead(public.staff, uuid, text, jsonb, jsonb, uuid, text, jsonb, text, boolean) from public, anon, authenticated;

-- Same signature as before, so CREATE OR REPLACE keeps the grants (authenticated only) and the public wrapper.
create or replace function private.walkin_create_lead_with_privacy(p_request_id uuid, p_brand text, p_contact jsonb, p_survey jsonb, p_owner uuid, p_notice_version text, p_notice_presented boolean, p_followup_requested boolean, p_survey_consent boolean)
 returns public.leads
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_actor public.staff := private.walkin_lock_actor(p_owner);
  v_notice jsonb := private.walkin_privacy_notice(p_brand);
begin
  if p_request_id is null or p_owner is null or p_notice_presented is distinct from true
    or p_followup_requested is distinct from true or p_survey_consent is null
    or p_notice_version is distinct from v_notice->>'version' then
    raise exception 'invalid_privacy_choice' using errcode = '22023';
  end if;
  return private.walkin_insert_lead(v_actor, p_request_id, p_brand, p_contact, p_survey, p_owner, p_notice_version,
    v_notice, encode(sha256(convert_to(v_notice::text, 'UTF8')), 'hex'), p_survey_consent);
end
$function$
;

-- One enquiry as staff see it. No ip_hash, no notice_snapshot. The duplicate hint is the newest Lead whose normalised phone matches.
-- shortcut: scans leads once per open enquiry (<= 200 rows), upgrade to an expression index on private.web_phone_digits(leads.phone) if Leads grow large.
create function private.web_enquiry_json(p_id uuid) returns jsonb
language sql set search_path = '' as $$
  select jsonb_build_object(
    'id', e.id, 'brand', e.brand, 'full_name', e.full_name, 'phone', e.phone, 'line_id', e.line_id,
    'model_code', e.model_code, 'message', e.message, 'notice_version', e.notice_version, 'submitted_at', e.submitted_at,
    'status', e.status, 'handler_id', e.handler_id, 'handler_name', h.full_name, 'claimed_at', e.claimed_at,
    'closed_by', e.closed_by, 'closed_at', e.closed_at, 'lead_id', e.lead_id, 'version', e.version,
    'is_stale', e.status in ('new', 'claimed') and coalesce(e.claimed_at, e.submitted_at) < clock_timestamp() - interval '30 days',
    'duplicate', d.hint)
  from private.web_enquiries e
  left join public.staff h on h.id = e.handler_id
  left join lateral (
    select jsonb_build_object('lead_id', l.id, 'name', btrim(l.first_name || ' ' || l.last_name), 'brand', l.brand, 'owner_name', o.full_name) as hint
    from public.leads l join public.staff o on o.id = l.owner_id
    where e.status in ('new', 'claimed') and e.phone_digits <> '' and private.web_phone_digits(l.phone) = e.phone_digits
    order by l.created_at desc, l.id limit 1) d on true
  where e.id = p_id
$$;
revoke all on function private.web_enquiry_json(uuid) from public, anon, authenticated;

-- Staff RPCs. Every active sale/executive may call them (ADR 0083 §6); authenticated only.
create function public.web_enquiry_list(p_include_closed boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actor public.staff := private.walkin_lock_actor();
begin
  return jsonb_build_object(
    'new_count', (select count(*) from private.web_enquiries where status = 'new'),
    'items', coalesce((select jsonb_agg(private.web_enquiry_json(x.id) order by x.submitted_at desc, x.id)
      from (select id, submitted_at from private.web_enquiries
        where coalesce(p_include_closed, false) or status in ('new', 'claimed')
        order by submitted_at desc, id limit 200) x), '[]'::jsonb));
end
$$;

create function public.web_enquiry_claim(p_id uuid, p_expected_version bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.walkin_lock_actor();
  v_e private.web_enquiries;
begin
  select * into v_e from private.web_enquiries where id = p_id for update;
  if not found then raise exception 'enquiry_not_found' using errcode = '22023'; end if;
  if v_e.status = 'claimed' and v_e.handler_id = v_actor.id then return private.web_enquiry_json(p_id); end if;  -- replay
  if v_e.status = 'claimed' then raise exception 'already_claimed' using errcode = 'PT409'; end if;
  if v_e.status <> 'new' then raise exception 'enquiry_closed' using errcode = 'PT409'; end if;
  if p_expected_version is distinct from v_e.version then raise exception 'stale_enquiry' using errcode = 'PT409'; end if;
  update private.web_enquiries set status = 'claimed', handler_id = v_actor.id, claimed_at = clock_timestamp(), version = version + 1
    where id = p_id;
  return private.web_enquiry_json(p_id);
end
$$;

create function public.web_enquiry_reassign(p_id uuid, p_expected_version bigint, p_staff uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.walkin_lock_actor(p_staff);
  v_e private.web_enquiries;
begin
  if v_actor.role <> 'executive' then raise exception 'access_denied' using errcode = '42501'; end if;
  if p_staff is null or not exists (select 1 from public.staff where id = p_staff and is_active and role in ('sale', 'executive')) then
    raise exception 'invalid_handler' using errcode = '22023';
  end if;
  select * into v_e from private.web_enquiries where id = p_id for update;
  if not found then raise exception 'enquiry_not_found' using errcode = '22023'; end if;
  if v_e.status not in ('new', 'claimed') then raise exception 'enquiry_closed' using errcode = 'PT409'; end if;
  if p_expected_version is distinct from v_e.version then raise exception 'stale_enquiry' using errcode = 'PT409'; end if;
  update private.web_enquiries set status = 'claimed', handler_id = p_staff, claimed_at = clock_timestamp(), version = version + 1
    where id = p_id;
  return private.web_enquiry_json(p_id);
end
$$;

create function public.web_enquiry_close_duplicate(p_id uuid, p_expected_version bigint, p_lead_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.walkin_lock_actor();
  v_e private.web_enquiries;
begin
  select * into v_e from private.web_enquiries where id = p_id for update;
  if not found then raise exception 'enquiry_not_found' using errcode = '22023'; end if;
  if v_actor.role <> 'executive' and v_e.handler_id is distinct from v_actor.id then
    raise exception 'access_denied' using errcode = '42501';
  end if;
  if v_e.status not in ('new', 'claimed') then raise exception 'enquiry_closed' using errcode = 'PT409'; end if;
  if p_expected_version is distinct from v_e.version then raise exception 'stale_enquiry' using errcode = 'PT409'; end if;
  if p_lead_id is null or not exists (select 1 from public.leads where id = p_lead_id) then
    raise exception 'invalid_lead' using errcode = '22023';
  end if;
  update private.web_enquiries set status = 'duplicate', lead_id = p_lead_id, closed_by = v_actor.id, closed_at = clock_timestamp(),
    ip_hash = null, version = version + 1 where id = p_id;
  return private.web_enquiry_json(p_id);
end
$$;

create function public.web_enquiry_delete(p_id uuid, p_expected_version bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.walkin_lock_actor();
  v_e private.web_enquiries;
begin
  select * into v_e from private.web_enquiries where id = p_id for update;
  if not found then raise exception 'enquiry_not_found' using errcode = '22023'; end if;
  if v_actor.role <> 'executive' and v_e.handler_id is distinct from v_actor.id then
    raise exception 'access_denied' using errcode = '42501';
  end if;
  if v_e.status not in ('new', 'claimed') then raise exception 'enquiry_closed' using errcode = 'PT409'; end if;
  if p_expected_version is distinct from v_e.version then raise exception 'stale_enquiry' using errcode = 'PT409'; end if;
  delete from private.web_enquiries where id = p_id;
  return jsonb_build_object('ok', true);
end
$$;

-- Convert: the handler or an executive turns the enquiry into a Lead through the walk-in insert helper.
-- A non-executive must be the owner (helper rule), and the owner must be an active sale (helper rule).
-- The initial privacy event copies the enquiry's notice version, hash and snapshot; notice_presented and followup_requested are true,
-- survey_consent is false, the actor is the caller.
create function public.web_enquiry_convert(p_id uuid, p_expected_version bigint, p_contact jsonb, p_owner uuid, p_request_id uuid)
returns public.leads language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.walkin_lock_actor(p_owner);
  v_e private.web_enquiries;
  v_lead public.leads;
begin
  if p_request_id is null or p_owner is null then raise exception 'invalid_input' using errcode = '22023'; end if;
  select * into v_e from private.web_enquiries where id = p_id for update;
  if not found then raise exception 'enquiry_not_found' using errcode = '22023'; end if;
  if v_actor.role <> 'executive' and v_e.handler_id is distinct from v_actor.id then
    raise exception 'access_denied' using errcode = '42501';
  end if;
  -- Replay: this caller already converted it with this request id; the helper replays or reports a changed payload.
  if v_e.status = 'converted' and exists (select 1 from public.leads where id = v_e.lead_id and created_by = v_actor.id and create_request_id = p_request_id) then
    return private.walkin_insert_lead(v_actor, p_request_id, v_e.brand, p_contact, '{}', p_owner, v_e.notice_version,
      v_e.notice_snapshot, v_e.notice_hash, false);
  end if;
  if v_e.status not in ('new', 'claimed') then raise exception 'enquiry_closed' using errcode = 'PT409'; end if;
  if p_expected_version is distinct from v_e.version then raise exception 'stale_enquiry' using errcode = 'PT409'; end if;
  v_lead := private.walkin_insert_lead(v_actor, p_request_id, v_e.brand, p_contact, '{}', p_owner, v_e.notice_version,
    v_e.notice_snapshot, v_e.notice_hash, false);
  update private.web_enquiries set status = 'converted', lead_id = v_lead.id, closed_by = v_actor.id, closed_at = clock_timestamp(),
    ip_hash = null, version = version + 1 where id = p_id;
  return v_lead;
end
$$;

revoke all on function public.web_enquiry_list(boolean), public.web_enquiry_claim(uuid, bigint), public.web_enquiry_reassign(uuid, bigint, uuid),
  public.web_enquiry_close_duplicate(uuid, bigint, uuid), public.web_enquiry_delete(uuid, bigint),
  public.web_enquiry_convert(uuid, bigint, jsonb, uuid, uuid) from public, anon;
grant execute on function public.web_enquiry_list(boolean), public.web_enquiry_claim(uuid, bigint), public.web_enquiry_reassign(uuid, bigint, uuid),
  public.web_enquiry_close_duplicate(uuid, bigint, uuid), public.web_enquiry_delete(uuid, bigint),
  public.web_enquiry_convert(uuid, bigint, jsonb, uuid, uuid) to authenticated;

commit;

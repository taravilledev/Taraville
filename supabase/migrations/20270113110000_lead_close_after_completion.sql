-- ADR 0100. A Baan Kunapap Project whose sale is completed no longer keeps its Lead open. public.projects.status stays 'active'
-- after completion because Stock still records late bills, repairs and contractor payments on it; the sale says it is finished.

-- The one definition of "still running" and "bought from us". Definer because private.sales_cases is not readable by authenticated,
-- who reach this through the security-invoker view below; it answers with two booleans only.
create function private.walkin_lead_work(p_lead_id uuid)
returns table (has_running_project boolean, has_completed_sale boolean)
language sql stable security definer set search_path = '' as $$
  select
    exists (select 1 from public.projects p where p.lead_id = p_lead_id and p.status = 'active'
      and not exists (select 1 from private.sales_cases c where c.project_id = p.id and c.status = 'completed')),
    exists (select 1 from private.sales_cases c where c.lead_id = p_lead_id and c.status = 'completed')
$$;
revoke all on function private.walkin_lead_work(uuid) from public, anon, authenticated;
grant execute on function private.walkin_lead_work(uuid) to authenticated;

-- Unchanged signature. Blocks on a running Project instead of any active one, and takes "bought with us" for Baan Kunapap once a sale is completed.
CREATE OR REPLACE FUNCTION private.walkin_close_lead(p_lead_id uuid, p_expected_version bigint, p_request_id uuid, p_reason text, p_reason_text text DEFAULT NULL::text)
 RETURNS leads
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor public.staff := private.walkin_lock_actor();
  v_lead public.leads;
  v_work record;
  v_existing public.lead_status_events;
  v_text text := nullif(btrim(p_reason_text), '');
  v_now timestamptz := clock_timestamp();
begin
  if p_request_id is null or p_reason is null
    or p_reason not in ('not_interested', 'bought_elsewhere', 'not_ready', 'unreachable', 'duplicate', 'other', 'bought_with_us')
    or (p_reason = 'other') is distinct from (v_text is not null)
    or length(v_text) > 500 then
    raise exception 'invalid_close_reason' using errcode = '22023';
  end if;
  select * into v_lead from public.leads where id = p_lead_id for update;
  if v_lead.id is null or (v_actor.role = 'sale' and v_lead.owner_id <> v_actor.id) then
    raise exception 'access_denied' using errcode = '42501';
  end if;
  select * into v_work from private.walkin_lead_work(p_lead_id);
  if p_reason = 'bought_with_us' and v_lead.brand <> 'TARAVILLE' and not v_work.has_completed_sale then
    raise exception 'invalid_close_reason' using errcode = '22023';
  end if;
  select * into v_existing from public.lead_status_events where lead_id = p_lead_id
    and actor_id = v_actor.id and request_id = p_request_id;
  if v_existing.id is not null then
    if v_existing.kind <> 'close' or v_existing.reason <> p_reason or v_existing.reason_text is distinct from v_text then
      raise exception 'request_conflict' using errcode = '22023';
    end if;
    return v_lead;
  end if;
  if p_expected_version is null or v_lead.version <> p_expected_version then
    raise exception 'stale_lead' using errcode = 'PT409';
  end if;
  if v_lead.closed_at is not null or v_work.has_running_project then
    raise exception 'invalid_lead_state' using errcode = '22023';
  end if;
  insert into public.lead_status_events (lead_id, actor_id, request_id, kind, reason, reason_text, recorded_at)
  values (p_lead_id, v_actor.id, p_request_id, 'close', p_reason, v_text, v_now);
  update public.leads set closed_at = v_now, closed_by = v_actor.id, closed_reason = p_reason,
    version = version + 1, updated_at = v_now where id = p_lead_id returning * into v_lead;
  return v_lead;
end
$function$;

-- Closed now outranks an opened Project (changes ADR 0008): a closed Lead may keep a completed Project, and a running one cannot be closed.
create or replace function private.walkin_lead_stage(l public.leads) returns text
language sql stable security invoker set search_path = '' as $$
  select case
    when l.closed_at is not null then 'closed'
    when exists (select 1 from public.projects p where p.lead_id = l.id and p.status = 'active') then 'project_opened'
    when exists (select 1 from public.lead_privacy_events e where e.lead_id = l.id and e.kind = 'contact') then 'contacted'
    else 'received'
  end
$$;

-- 12-month review: has_active_project now means a running one; has_completed_sale is appended for the "bought with us" label.
-- Which Leads are listed and when they are due do not change.
create or replace view public.walkin_retention_due with (security_invoker = true) as
  select l.id, l.brand, l.owner_id, l.last_contact_at, d.review_due_at,
    w.has_running_project as has_active_project,
    l.closed_reason,
    a.at as last_activity_at, a.kind as last_activity_kind,
    w.has_completed_sale
  from public.leads l
  left join lateral private.walkin_lead_last_activity(l.id) a on true
  cross join lateral private.walkin_lead_work(l.id) w
  cross join lateral (select ((greatest(coalesce(l.last_contact_at, l.created_at), a.at)
    at time zone 'Asia/Bangkok') + interval '12 months') at time zone 'Asia/Bangkok' as review_due_at) d
  where (select private.walkin_actor_role()) = 'executive'
    and d.review_due_at <= now();
revoke all on public.walkin_retention_due from public, anon, authenticated;
grant select on public.walkin_retention_due to authenticated;

-- sales_cases_for_lead also says whether the caller may open a Project from this Lead. can_create cannot answer that for
-- Baan Kunapap: it is true only once a Project without a sale exists, so the open button showed to staff whose sale would be refused.
CREATE OR REPLACE FUNCTION private.sales_cases_for_lead(p_lead_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_cases jsonb; v_can_open_project boolean; v_can_create boolean; v_lead public.leads;
begin
  perform private.sales_actor();
  select * into v_lead from public.leads where id=p_lead_id;
  if not found then return jsonb_build_object('cases','[]'::jsonb,'can_create',false,'can_open_project',false); end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id',case when s.can_open then s.id end,'code',s.code,'status',s.status,'brand',s.brand,'project_id',s.project_id,
      'can_open',s.can_open,'can_finance',s.can_finance) order by s.created_at desc,s.id),'[]')
    into v_cases
    from (select c.*, private.sales_allowed('financial.view',c.id) as can_finance,
            private.sales_allowed('financial.view',c.id) or private.sales_allowed('case.view',c.id) as can_open
          from private.sales_cases c where c.lead_id=p_lead_id) s;
  v_can_open_project := v_lead.closed_at is null and private.sales_allowed('case.create',null,p_lead_id);
  -- sales_cases.project_id is unique and cancelled cases keep it, so a Project with any case cannot start another.
  v_can_create := v_can_open_project
    and (v_lead.brand='TARAVILLE' or exists(select 1 from public.projects p where p.lead_id=p_lead_id and p.status='active'
      and not exists(select 1 from private.sales_cases c where c.project_id=p.id)));
  return jsonb_build_object('cases',v_cases,'can_create',v_can_create,'can_open_project',v_can_open_project);
end $function$;

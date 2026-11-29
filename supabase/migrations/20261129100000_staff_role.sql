-- ADR 0068 Decision 4 / ADR 0025: the `staff` role (Stock-only in the MVP).
-- Fail-closed first: every sales and walk-in root gate admits only sale/executive before the CHECK is widened.
-- Fix list: docs/delivery/review-staff-role-2026-11-29.md. No signature changes, so no overloads.
begin;

-- Walk-in root gate: closes the seven RPCs that only excluded role 'sale'.
create or replace function private.walkin_lock_actor(p_owner uuid default null) returns public.staff
language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff;
begin
  perform s.id from public.staff s
    where s.id = auth.uid() or s.id = p_owner order by s.id for share;
  select * into v_actor from public.staff where id = auth.uid() and is_active and role in ('sale', 'executive');
  if v_actor.id is null then
    raise exception 'access_denied' using errcode = '42501';
  end if;
  return v_actor;
end
$$;

-- Sales root gate: also makes sales_bootstrap, sales_case_list, sales_lead_tags and sales_work_queue raise for staff.
create or replace function private.sales_actor() returns public.staff
language plpgsql security definer set search_path = '' as $$
declare v_actor public.staff;
begin
  select * into v_actor from public.staff
    where id = auth.uid() and is_active and role in ('sale', 'executive') for share;
  if not found then raise exception using errcode = '42501', message = 'active_staff_required'; end if;
  return v_actor;
end $$;

-- Any active staff row, whatever the role. Stock RPCs take their actor from here (contract §2.2).
create function private.stock_actor() returns public.staff
language plpgsql security definer set search_path = '' as $$
declare v_actor public.staff;
begin
  select * into v_actor from public.staff where id = auth.uid() and is_active for share;
  if not found then raise exception using errcode = '42501', message = 'active_staff_required'; end if;
  return v_actor;
end $$;
revoke all on function private.stock_actor() from public, anon, authenticated;

-- Latest body is 20261119120000; the only change is the staff line. Stock actions keep reaching the capability row.
create or replace function private.sales_allowed(p_action text,p_case_id uuid default null,p_lead_id uuid default null)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare v_role text; v_own boolean := false; v_cap private.sales_capabilities;
begin
  select role into v_role from public.staff where id=auth.uid() and is_active;
  if not found then return false; end if;
  if v_role not in ('sale','executive') and p_action not like 'stock.%' then return false; end if;
  if p_case_id is not null then
    select case when p_action in ('case.view','case.edit','acceptance.record') then c.responsible_id=auth.uid()
      else l.owner_id=auth.uid() end into v_own from private.sales_cases c join public.leads l on l.id=c.lead_id where c.id=p_case_id;
  elsif p_lead_id is not null then select owner_id=auth.uid() into v_own from public.leads where id=p_lead_id; end if;
  select * into v_cap from private.sales_capabilities where staff_id=auth.uid() and action=p_action;
  if found then return v_cap.enabled and (v_cap.scope='all' or coalesce(v_own,false)); end if;
  if v_role='executive' then return true; end if;
  return (p_action='financial.view' or (v_role='sale' and p_action in ('case.view','case.edit','case.create',
    'financial.prepare','billing.issue','acceptance.record','contract.sign','financial.confirm','receipt.issue')))
    and coalesce(v_own,false);
end $$;

-- Grant target: a staff user can hold Stock grants only. Latest body is 20261102163220.
create or replace function private.sales_set_capability(p_staff_id uuid,p_action text,p_scope text,p_enabled boolean,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor public.staff; v_payload jsonb := jsonb_build_object('staff',p_staff_id,'action',p_action,'scope',p_scope,'enabled',p_enabled);
  v_result jsonb;
begin
  perform 1 from public.staff where id in (auth.uid(),p_staff_id) order by id for update;
  v_actor := private.sales_actor();
  if v_actor.role <> 'executive' then raise exception using errcode='42501',message='executive_required'; end if;
  if not exists(select 1 from public.staff where id = p_staff_id and is_active) then
    raise exception using errcode='22023',message='active_staff_required';
  end if;
  if p_action not like 'stock.%' and exists(select 1 from public.staff where id = p_staff_id and role = 'staff') then
    raise exception using errcode='22023',message='stock_only_role';
  end if;
  v_result := private.sales_replay('capability.set',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  insert into private.sales_capabilities(staff_id,action,enabled,scope,changed_by)
    values(p_staff_id,p_action,p_enabled,p_scope,v_actor.id)
    on conflict(staff_id,action) do update set enabled = excluded.enabled,scope = excluded.scope,changed_by = excluded.changed_by,changed_at = now();
  insert into private.sales_events(actor_id,action,detail) values(v_actor.id,'capability.set',v_payload);
  return private.sales_remember('capability.set',p_request_id,v_payload,jsonb_build_object('ok',true));
end $$;

-- Grant target: a case is never assigned to a staff user. Latest body is 20261102164453.
create or replace function private.sales_assign_case(p_case_id uuid,p_expected_version bigint,p_responsible_id uuid,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor public.staff := private.sales_actor(); v_case private.sales_cases; v_result jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_expected_version,'responsible',p_responsible_id);
begin
  if v_actor.role <> 'executive' then raise exception using errcode='42501',message='executive_required'; end if;
  select * into v_case from private.sales_cases where id = p_case_id for update;
  if not found then raise exception using errcode='42501',message='case_unavailable'; end if;
  v_result := private.sales_replay('case.assign',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if p_expected_version is distinct from v_case.version then raise exception using errcode='PT409',message='stale_case'; end if;
  if not exists(select 1 from public.staff where id = p_responsible_id and is_active and role in ('sale','executive')) then
    raise exception using errcode='22023',message='active_responsible_required';
  end if;
  update private.sales_cases set responsible_id = p_responsible_id,version = version + 1,updated_at = now()
    where id = p_case_id returning * into v_case;
  insert into private.sales_events(case_id,actor_id,action,detail)
    values(p_case_id,v_actor.id,'case.assign',jsonb_build_object('responsible_id',p_responsible_id));
  return private.sales_remember('case.assign',p_request_id,v_payload,jsonb_build_object('id',p_case_id,'version',v_case.version));
end $$;

-- Latest body is 20261105000100. A caller who cannot read the Lead used to get an empty answer without
-- the actor check; passing null runs it first (raises for staff) and still returns the empty answer.
create or replace function public.sales_cases_for_lead(p_lead_id uuid) returns jsonb
language sql security invoker set search_path='' as $$
  select private.sales_cases_for_lead(case when exists(select 1 from public.leads where id=p_lead_id) then p_lead_id end) $$;

-- Widen the role allowlist and let every active staff row read its own row (requireStaff needs it).
alter table public.staff drop constraint staff_role_check;
alter table public.staff add constraint staff_role_check check (role in ('sale', 'executive', 'staff'));
create policy staff_self_read on public.staff for select to authenticated using (
  id = (select auth.uid()) and is_active
);

commit;

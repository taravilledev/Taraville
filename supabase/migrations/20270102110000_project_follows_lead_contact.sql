begin;
-- A project copies the lead's name and phone into customer_snapshot when it opens. Until the contract is signed that copy
-- follows later edits to the lead, except a value staff changed on the project itself. Documents keep their own copies.
-- The address is left out: withdrawing survey consent empties it on the lead, and that must not empty it on the project.

-- Same composition as private.sales_create_case.
create function private.walkin_lead_name(l public.leads) returns text
language sql immutable security invoker set search_path = '' as $$
  select btrim(concat_ws(' ', nullif(l.name_title, ''), l.first_name, nullif(l.last_name, '')))
$$;
revoke all on function private.walkin_lead_name(public.leads) from public, anon, authenticated;

create or replace function private.walkin_update_lead(
  p_lead_id uuid, p_expected_version bigint, p_contact jsonb, p_survey jsonb
) returns public.leads language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.walkin_lock_actor();
  v_lead public.leads; v_old public.leads; v_name text; v_old_name text;
begin
  select * into v_lead from public.leads where id = p_lead_id for update;
  if v_lead.id is null or (v_actor.role = 'sale' and v_lead.owner_id <> v_actor.id) then
    raise exception 'access_denied' using errcode = '42501';
  end if;
  if p_expected_version is null or v_lead.version <> p_expected_version then
    raise exception 'stale_lead' using errcode = 'PT409';
  end if;
  perform private.walkin_validate_input(v_lead.brand, p_contact, p_survey);
  v_old := v_lead;
  update public.leads set
    name_title = coalesce(p_contact->>'name_title', ''),
    first_name = p_contact->>'first_name',
    last_name = coalesce(p_contact->>'last_name', ''),
    phone = p_contact->>'phone', line_id = coalesce(p_contact->>'line_id', ''),
    survey = p_survey, version = version + 1, updated_at = clock_timestamp()
  where id = v_lead.id returning * into v_lead;

  v_name := private.walkin_lead_name(v_lead); v_old_name := private.walkin_lead_name(v_old);
  -- The same open statuses as private.sales_save_case; the version bump stops an open project form from restoring the old name.
  with followed as (
    update private.sales_cases c set
      customer_snapshot = c.customer_snapshot || jsonb_strip_nulls(jsonb_build_object(
        'full_name', case when c.customer_snapshot->>'full_name' = v_old_name then v_name end,
        'phone', case when c.customer_snapshot->>'phone' = v_old.phone then v_lead.phone end)),
      version = c.version + 1, updated_at = now()
    where c.lead_id = v_lead.id and c.status in ('draft', 'reserved')
      and ((v_name <> v_old_name and c.customer_snapshot->>'full_name' = v_old_name)
        or (v_lead.phone <> v_old.phone and c.customer_snapshot->>'phone' = v_old.phone))
    returning c.id, c.version)
  insert into private.sales_events(case_id, actor_id, action, detail)
    select id, v_actor.id, 'case.save', jsonb_build_object('version', version) from followed;
  return v_lead;
end
$$;

-- Projects already left behind: still open, and still holding the exact name and phone copied when they opened.
-- Equal created_at means the customer row was made from this lead in the same transaction, not picked from another sale.
update private.sales_cases c set
  customer_snapshot = c.customer_snapshot || jsonb_build_object('full_name', private.walkin_lead_name(l), 'phone', l.phone),
  version = c.version + 1, updated_at = now()
from public.leads l, private.sales_customers cu
where l.id = c.lead_id and cu.id = c.customer_id and cu.created_at = c.created_at and c.status in ('draft', 'reserved')
  and c.customer_snapshot->>'full_name' = cu.full_name and c.customer_snapshot->>'phone' = cu.phone
  and (cu.full_name, cu.phone) is distinct from (private.walkin_lead_name(l), l.phone);
commit;

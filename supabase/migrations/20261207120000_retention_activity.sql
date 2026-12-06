-- ADR 0077. The 12-month retention review counts from the latest sales activity on the lead
-- (Project opened, quotation issued, payment not voided), falling back to created_at when
-- last_contact_at is empty. Existing view columns keep their order; two columns are appended.

-- Private sales tables are not readable by authenticated, so the view reads them through this
-- definer function, which answers executives only (same pattern as private.walkin_actor_role).
create function private.walkin_lead_last_activity(p_lead_id uuid)
returns table (at timestamptz, kind text)
language sql stable security definer set search_path = '' as $$
  select a.at, a.kind from (
    select p.created_at, 'project' from public.projects p where p.lead_id = p_lead_id
    union all
    -- Cancelled and superseded quotations still count: the customer dealt with us that day.
    select d.finalized_at, 'quotation' from private.sales_documents d
      join private.sales_cases c on c.id = d.case_id
      where c.lead_id = p_lead_id and d.kind = 'quotation' and d.finalized_at is not null
    union all
    select y.confirmed_at, 'payment' from private.sales_payments y
      join private.sales_cases c on c.id = y.case_id
      where c.lead_id = p_lead_id and y.voided_at is null
  ) a(at, kind)
  where (select private.walkin_actor_role()) = 'executive'
  order by a.at desc limit 1
$$;
revoke all on function private.walkin_lead_last_activity(uuid) from public, anon, authenticated;
grant execute on function private.walkin_lead_last_activity(uuid) to authenticated;

create or replace view public.walkin_retention_due with (security_invoker = true) as
  select l.id, l.brand, l.owner_id, l.last_contact_at, d.review_due_at,
    exists (select 1 from public.projects p where p.lead_id = l.id and p.status = 'active') as has_active_project,
    l.closed_reason,
    a.at as last_activity_at, a.kind as last_activity_kind
  from public.leads l
  left join lateral private.walkin_lead_last_activity(l.id) a on true
  cross join lateral (select ((greatest(coalesce(l.last_contact_at, l.created_at), a.at)
    at time zone 'Asia/Bangkok') + interval '12 months') at time zone 'Asia/Bangkok' as review_due_at) d
  where (select private.walkin_actor_role()) = 'executive'
    and d.review_due_at <= now();
revoke all on public.walkin_retention_due from public, anon, authenticated;
grant select on public.walkin_retention_due to authenticated;

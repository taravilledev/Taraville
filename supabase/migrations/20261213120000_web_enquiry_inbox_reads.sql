-- ADR 0083 / #131 phase 3: two small read RPCs for the back-office inbox.
-- public.web_enquiry_new_count(): the number of enquiries nobody has claimed yet, for the nav badge, so the badge does not run the full list.
-- public.web_enquiry_for_lead(p_lead_id): the website enquiry a Lead came from (converted, else the newest duplicate close), for the Lead page.
-- Both need an active staff member or executive (private.walkin_lock_actor), like the other web_enquiry_* staff RPCs. anon is refused.
-- Both stay volatile (the default): walkin_lock_actor takes FOR SHARE locks, and PostgREST runs stable functions read-only.
-- Not applied to any remote project.
-- Rollback: drop function public.web_enquiry_new_count(), public.web_enquiry_for_lead(uuid);
begin;

create function public.web_enquiry_new_count() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_actor public.staff := private.walkin_lock_actor();
begin
  return (select count(*)::integer from private.web_enquiries where status = 'new');
end
$$;

-- No ip_hash and no notice snapshot, same as private.web_enquiry_json. A converted enquiry wins over a duplicate close;
-- among duplicates the newest submission is shown, so the choice is deterministic.
create function public.web_enquiry_for_lead(p_lead_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actor public.staff := private.walkin_lock_actor();
begin
  return (select jsonb_build_object('submitted_at', e.submitted_at, 'model_code', e.model_code, 'message', e.message, 'status', e.status)
    from private.web_enquiries e where e.lead_id = p_lead_id and e.status in ('converted', 'duplicate')
    order by (e.status = 'converted') desc, e.submitted_at desc, e.id limit 1);
end
$$;

revoke all on function public.web_enquiry_new_count(), public.web_enquiry_for_lead(uuid) from public, anon;
grant execute on function public.web_enquiry_new_count(), public.web_enquiry_for_lead(uuid) to authenticated;

commit;

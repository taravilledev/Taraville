-- #133: "คืนค่าเริ่มต้น" removes the per-person row, so the person follows the role default again, including later changes to it.
-- Additive: sales_set_capability is unchanged. Apply before the code. Rollback: drop both functions.
begin;
create function private.sales_clear_capability(p_staff_id uuid,p_action text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor public.staff; v_payload jsonb := jsonb_build_object('staff',p_staff_id,'action',p_action);
  v_result jsonb; v_old private.sales_capabilities;
begin
  perform 1 from public.staff where id in (auth.uid(),p_staff_id) order by id for update;
  v_actor := private.sales_actor();
  if v_actor.role <> 'executive' then raise exception using errcode='42501',message='executive_required'; end if;
  if not exists(select 1 from public.staff where id = p_staff_id and is_active) then
    raise exception using errcode='22023',message='active_staff_required';
  end if;
  v_result := private.sales_replay('capability.clear',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  delete from private.sales_capabilities where staff_id = p_staff_id and action = p_action returning * into v_old;
  -- Already on the default: nothing changed, so no event.
  if found then
    insert into private.sales_events(actor_id,action,detail) values(v_actor.id,'capability.clear',
      v_payload || jsonb_build_object('old',jsonb_build_object('enabled',v_old.enabled,'scope',v_old.scope)));
  end if;
  return private.sales_remember('capability.clear',p_request_id,v_payload,jsonb_build_object('ok',true));
end $$;
create function public.sales_clear_capability(p_staff_id uuid,p_action text,p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.sales_clear_capability(p_staff_id,p_action,p_request_id)
$$;
revoke all on function private.sales_clear_capability(uuid,text,uuid),public.sales_clear_capability(uuid,text,uuid) from public,anon,authenticated;
grant execute on function private.sales_clear_capability(uuid,text,uuid),public.sales_clear_capability(uuid,text,uuid) to authenticated;
commit;

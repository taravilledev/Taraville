begin;

-- Grantable Stock actions (contract-stock-mvp §2.3). Grants are never auto-added: RPCs check "Implies" themselves.
alter table private.sales_capabilities drop constraint sales_capabilities_action_check;
alter table private.sales_capabilities add constraint sales_capabilities_action_check check (action in (
  'case.view','case.create','case.edit','financial.view','financial.prepare',
  'financial.confirm','receipt.issue','receipt.cancel','refund.request',
  'refund.approve','refund.pay','contract.sign','contract.amend','contract.cancel',
  'billing.issue','acceptance.record','catalog.manage',
  'stock.view','stock.cost_view','stock.receive','stock.issue',
  'stock.product.maintain','stock.supplier.maintain','stock.project.maintain'
));
alter table private.sales_capabilities add constraint sales_capabilities_stock_scope_all
  check (action not like 'stock.%' or scope = 'all');

-- Same signature and body as 20261129100000, plus stock_scope_all_only (raised before the CHECK can surface a raw 23514).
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
  if p_action like 'stock.%' and p_scope is distinct from 'all' then
    raise exception using errcode='22023',message='stock_scope_all_only';
  end if;
  v_result := private.sales_replay('capability.set',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  insert into private.sales_capabilities(staff_id,action,enabled,scope,changed_by)
    values(p_staff_id,p_action,p_enabled,p_scope,v_actor.id)
    on conflict(staff_id,action) do update set enabled = excluded.enabled,scope = excluded.scope,changed_by = excluded.changed_by,changed_at = now();
  insert into private.sales_events(actor_id,action,detail) values(v_actor.id,'capability.set',v_payload);
  return private.sales_remember('capability.set',p_request_id,v_payload,jsonb_build_object('ok',true));
end $$;

commit;

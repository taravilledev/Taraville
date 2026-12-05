begin;

-- The caller's own Stock grants, so screens can hide what a click would refuse (B14). Read-only: each flag is private.sales_allowed,
-- the same check the write RPCs make, so a hidden form and a refused submit can never disagree. Not stable: stock_actor locks the staff row.
create function private.stock_access() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
begin
  return jsonb_build_object(
    'view', private.sales_allowed('stock.view'),
    'cost_view', private.sales_allowed('stock.cost_view'),
    'receive', private.sales_allowed('stock.receive'),
    'issue', private.sales_allowed('stock.issue'),
    'product_maintain', private.sales_allowed('stock.product.maintain'),
    'supplier_maintain', private.sales_allowed('stock.supplier.maintain'),
    'project_maintain', private.sales_allowed('stock.project.maintain'),
    'is_executive', v_actor.role = 'executive');
end $$;

create function public.stock_access() returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_access() $$;

revoke all on function private.stock_access(), public.stock_access() from public, anon, authenticated;
grant execute on function private.stock_access(), public.stock_access() to authenticated;

commit;

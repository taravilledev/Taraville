begin;

-- Work Queue (ADR 0072): warehouse Lots from confirmed, non-reversed bills still open after 14 days.
-- Executive only, read only, no cost figures. Age counts from the bill's confirmed_at.
create function private.stock_work_queue() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_total integer;
  v_bills jsonb;
begin
  if not private.sales_allowed('stock.view') then raise exception using errcode = '42501', message = 'sales_permission_denied'; end if;
  if v_actor.role <> 'executive' then raise exception using errcode = '42501', message = 'executive_required'; end if;


  with q as (
    select b.id, b.number, b.confirmed_at, b.confirmed_by, b.supplier_id
      from private.stock_bills b
     where b.state = 'confirmed' and b.reversed_at is null and b.confirmed_at < now() - interval '14 days'
       and exists (select 1 from private.stock_bill_lines l join private.stock_lots t on t.bill_line_id = l.id
                    where l.bill_id = b.id and t.source = 'bill' and t.open_qty > 0)
  )
  select (select count(*) from q),
         coalesce(jsonb_agg(jsonb_build_object(
           'id', o.id, 'number', o.number, 'confirmed_at', o.confirmed_at,
           'confirmed_by_name', s.full_name, 'supplier_name', sp.name,
           'days', floor(extract(epoch from now() - o.confirmed_at) / 86400)::integer,
           'lines', (select jsonb_agg(jsonb_build_object('product_id', p.id, 'product_name', p.name, 'unit', u.label,
                        'open_qty', t.open_qty, 'qty_decimals', p.qty_decimals) order by p.name, t.id)
                       from private.stock_bill_lines l
                       join private.stock_lots t on t.bill_line_id = l.id and t.source = 'bill' and t.open_qty > 0
                       join private.stock_products p on p.id = t.product_id
                       join private.stock_units u on u.id = p.unit_id
                      where l.bill_id = o.id)
         ) order by o.confirmed_at, o.id), '[]')
    into v_total, v_bills
    from (select * from q order by confirmed_at, id limit 20) o  -- shortcut: first 20 oldest bills only; add paging if the queue grows past that
    left join public.staff s on s.id = o.confirmed_by
    left join private.stock_suppliers sp on sp.id = o.supplier_id;

  return jsonb_build_object('total_bills', v_total, 'bills', v_bills);
end $$;

create function public.stock_work_queue() returns jsonb
language sql security invoker set search_path = '' as $$ select private.stock_work_queue() $$;

revoke all on function private.stock_work_queue(), public.stock_work_queue() from public, anon, authenticated;
grant execute on function private.stock_work_queue(), public.stock_work_queue() to authenticated;

commit;

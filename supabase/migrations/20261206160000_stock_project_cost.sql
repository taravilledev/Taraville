begin;

-- Per-Project cost view (ADR 0073, contract §7 A1): cost = pre-VAT, VAT beside it. Read only.
-- Money is returned as digit strings (satang), like the other stock reads.
create function private.stock_project_cost(p_project_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_result jsonb;
begin
  if not private.sales_allowed('stock.cost_view') then raise exception using errcode = '42501', message = 'sales_permission_denied'; end if;
  if not exists (select 1 from public.projects where id = p_project_id) then raise exception using errcode = '42501', message = 'project_unavailable'; end if;

  -- r: every cost row of the Project, classified. Reversal rows stay in, so a reversed document nets to 0 in the sums.
  -- live: r without reversed documents (the negating row and the row it cancels), for the row list.
  with r as materialized (
    select c.id, c.created_at, c.plot_id, c.pre_vat_cents, c.vat_cents, c.reverses_id, c.product_id, c.expense_category_id,
           c.slip_line_id, coalesce(c.bill_id, bl.bill_id) as bill_id,
           case when c.kind = 'material_stock' then 'material' when bl.kind = 'discount' then 'discount' else 'expense' end as category
      from private.stock_cost_rows c left join private.stock_bill_lines bl on bl.id = c.bill_line_id
     where c.project_id = p_project_id),
  live as (
    select x.* from r x where x.reverses_id is null and not exists (select 1 from r y where y.reverses_id = x.id)),
  top as (
    select x.id, x.created_at, x.category, x.plot_id, pl.name as plot_name, x.pre_vat_cents, x.vat_cents,
           -- An auto slip is shown as its bill: the user knows the bill, not the slip.
           case when s.source = 'issue' then 'issue' else 'bill' end as doc_kind,
           case when s.source = 'issue' then s.id else b.id end as doc_id,
           case when s.source = 'issue' then s.number else b.number end as doc_number,
           case x.category when 'material' then p.name when 'discount' then 'ส่วนลด' else ec.label end as label
      from live x
      left join private.stock_slip_lines sl on sl.id = x.slip_line_id
      left join private.stock_slips s on s.id = sl.slip_id
      left join private.stock_bills b on b.id = coalesce(x.bill_id, s.bill_id)
      left join private.stock_products p on p.id = x.product_id
      left join private.stock_expense_categories ec on ec.id = x.expense_category_id
      left join private.stock_project_plots pl on pl.id = x.plot_id
     order by x.created_at desc, x.id desc
     limit 200)  -- shortcut: latest 200 rows; add paging if a Project outgrows it
  select jsonb_build_object(
    'totals', (select jsonb_build_object(
        'material_cents', coalesce(sum(pre_vat_cents) filter (where category = 'material'), 0)::text,
        'expense_cents', coalesce(sum(pre_vat_cents) filter (where category = 'expense'), 0)::text,
        'discount_cents', coalesce(sum(pre_vat_cents) filter (where category = 'discount'), 0)::text,
        'pre_vat_cents', coalesce(sum(pre_vat_cents), 0)::text,
        'vat_cents', coalesce(sum(vat_cents), 0)::text,
        'paid_cents', coalesce(sum(pre_vat_cents + vat_cents), 0)::text) from r),
    'plots', coalesce((select jsonb_agg(jsonb_build_object('plot_id', g.plot_id, 'plot_name', g.plot_name,
        'material_cents', g.material::text, 'expense_cents', g.expense::text, 'discount_cents', g.discount::text,
        'pre_vat_cents', g.pre::text, 'vat_cents', g.vat::text) order by g.plot_name nulls last, g.plot_id)
      from (select x.plot_id, pl.name as plot_name,
                   coalesce(sum(x.pre_vat_cents) filter (where x.category = 'material'), 0) as material,
                   coalesce(sum(x.pre_vat_cents) filter (where x.category = 'expense'), 0) as expense,
                   coalesce(sum(x.pre_vat_cents) filter (where x.category = 'discount'), 0) as discount,
                   sum(x.pre_vat_cents) as pre, sum(x.vat_cents) as vat
              from r x left join private.stock_project_plots pl on pl.id = x.plot_id
             group by x.plot_id, pl.name) g), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'created_at', t.created_at,
        'doc_kind', t.doc_kind, 'doc_id', t.doc_id, 'doc_number', t.doc_number, 'category', t.category,
        'label', t.label, 'plot_id', t.plot_id, 'plot_name', t.plot_name,
        'pre_vat_cents', t.pre_vat_cents::text, 'vat_cents', t.vat_cents::text) order by t.created_at desc, t.id desc) from top t), '[]'::jsonb),
    'row_count', (select count(*) from live))
  into v_result;
  return v_result;
end $$;

-- Confirmed (and reversed) bills with a line for the Project, and its issue slips. No amounts.
create function private.stock_project_documents(p_project_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
begin
  if not private.sales_allowed('stock.view') then raise exception using errcode = '42501', message = 'sales_permission_denied'; end if;
  if not exists (select 1 from public.projects where id = p_project_id) then raise exception using errcode = '42501', message = 'project_unavailable'; end if;

  return coalesce((select jsonb_agg(jsonb_build_object('doc_kind', d.doc_kind, 'id', d.id, 'number', d.number, 'date', d.date,
      'plot_names', d.plot_names, 'reversed', d.reversed) order by d.date desc, d.id desc)
    from (
      select * from (
        select 'bill'::text as doc_kind, b.id, b.number, b.confirmed_at as date, b.reversed_at is not null as reversed,
               coalesce((select jsonb_agg(n order by n) from (select distinct pl.name as n from private.stock_bill_lines l
                           join private.stock_project_plots pl on pl.id = l.plot_id where l.bill_id = b.id and l.project_id = p_project_id) q), '[]'::jsonb) as plot_names
          from private.stock_bills b
         where b.state = 'confirmed' and exists (select 1 from private.stock_bill_lines l where l.bill_id = b.id and l.project_id = p_project_id)
        union all
        select 'issue', s.id, s.number, s.created_at, s.reversed_at is not null,
               coalesce((select jsonb_agg(n order by n) from (select distinct pl.name as n from private.stock_slip_lines l
                           join private.stock_project_plots pl on pl.id = l.plot_id where l.slip_id = s.id) q), '[]'::jsonb)
          from private.stock_slips s where s.project_id = p_project_id and s.source = 'issue'
      ) u order by u.date desc, u.id desc limit 100  -- shortcut: latest 100 documents; add paging if a Project outgrows it
    ) d), '[]'::jsonb);
end $$;

create function public.stock_project_cost(p_project_id uuid) returns jsonb
language sql security invoker set search_path = '' as $$ select private.stock_project_cost(p_project_id) $$;
create function public.stock_project_documents(p_project_id uuid) returns jsonb
language sql security invoker set search_path = '' as $$ select private.stock_project_documents(p_project_id) $$;

revoke all on function private.stock_project_cost(uuid), public.stock_project_cost(uuid), private.stock_project_documents(uuid), public.stock_project_documents(uuid) from public, anon, authenticated;
grant execute on function private.stock_project_cost(uuid), public.stock_project_cost(uuid), private.stock_project_documents(uuid), public.stock_project_documents(uuid) to authenticated;

commit;

-- The Project page groups cost as labour, material and other, like /costs and /summary (ADR 0094 decision 3).
-- Same body as 20270107100000 with the sums taken from cost_group. The discount keeps its own amount here.
-- expense_cents (labour + other) and the row category stay for the v0.20.0 page, which runs until the next deploy.
create or replace function private.stock_project_cost(p_project_id uuid)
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
           c.slip_line_id, coalesce(c.bill_id, bl.bill_id) as bill_id, c.payment_id,
           -- 0 once reversed: the two ledger rows already net to 0.
           case when pp.reversed_at is null then coalesce(pp.withheld_cents, 0) else 0 end as withheld_cents,
           case when pp.reversed_at is null and not pp.is_paid then pp.net_cents else 0 end as unpaid_cents,
           case when c.kind = 'material_stock' then 'material' when bl.kind = 'discount' then 'discount' else 'expense' end as category,
           case when c.kind = 'material_stock' then 'material' when bl.kind = 'discount' then 'discount' else coalesce(ec.cost_group, 'other') end as cost_group
      from private.stock_cost_rows c left join private.stock_bill_lines bl on bl.id = c.bill_line_id
      left join private.project_payments pp on pp.id = c.payment_id
      left join private.stock_expense_categories ec on ec.id = c.expense_category_id
     where c.project_id = p_project_id),
  live as (
    select x.* from r x where x.reverses_id is null and not exists (select 1 from r y where y.reverses_id = x.id)),
  top as (
    select x.id, x.created_at, x.category, x.plot_id, pl.name as plot_name, x.pre_vat_cents, x.vat_cents,
           -- An auto slip is shown as its bill: the user knows the bill, not the slip.
           case when x.payment_id is not null then 'payment' when s.source = 'issue' then 'issue' else 'bill' end as doc_kind,
           case when x.payment_id is not null then x.payment_id when s.source = 'issue' then s.id else b.id end as doc_id,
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
        'material_cents', coalesce(sum(pre_vat_cents) filter (where cost_group = 'material'), 0)::text,
        'labour_cents', coalesce(sum(pre_vat_cents) filter (where cost_group = 'labour'), 0)::text,
        'other_cents', coalesce(sum(pre_vat_cents) filter (where cost_group = 'other'), 0)::text,
        'expense_cents', coalesce(sum(pre_vat_cents) filter (where cost_group in ('labour','other')), 0)::text,
        'discount_cents', coalesce(sum(pre_vat_cents) filter (where cost_group = 'discount'), 0)::text,
        'pre_vat_cents', coalesce(sum(pre_vat_cents), 0)::text,
        'vat_cents', coalesce(sum(vat_cents), 0)::text,
        'paid_cents', coalesce(sum(pre_vat_cents + vat_cents - withheld_cents - unpaid_cents), 0)::text,
        'unpaid_cents', coalesce(sum(unpaid_cents), 0)::text) from r),
    'plots', coalesce((select jsonb_agg(jsonb_build_object('plot_id', g.plot_id, 'plot_name', g.plot_name,
        'material_cents', g.material::text, 'labour_cents', g.labour::text, 'other_cents', g.other::text,
        'expense_cents', (g.labour + g.other)::text, 'discount_cents', g.discount::text,
        'pre_vat_cents', g.pre::text, 'vat_cents', g.vat::text, 'paid_cents', g.paid::text, 'unpaid_cents', g.unpaid::text) order by g.plot_name nulls last, g.plot_id)
      from (select x.plot_id, pl.name as plot_name,
                   coalesce(sum(x.pre_vat_cents) filter (where x.cost_group = 'material'), 0) as material,
                   coalesce(sum(x.pre_vat_cents) filter (where x.cost_group = 'labour'), 0) as labour,
                   coalesce(sum(x.pre_vat_cents) filter (where x.cost_group = 'other'), 0) as other,
                   coalesce(sum(x.pre_vat_cents) filter (where x.cost_group = 'discount'), 0) as discount,
                   sum(x.pre_vat_cents) as pre, sum(x.vat_cents) as vat,
                   sum(x.pre_vat_cents + x.vat_cents - x.withheld_cents - x.unpaid_cents) as paid, sum(x.unpaid_cents) as unpaid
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

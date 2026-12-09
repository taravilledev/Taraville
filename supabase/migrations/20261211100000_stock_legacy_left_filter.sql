-- BKP Stock B16b (ADR 0074, amended 2026-12-09): the picker can show what the old system still had on its books, as a hint for the opening count.
-- legacy_balance = quantity bought − quantity issued per product in the 2026-11-27 dump, whose data stops mid-October 2026. It can be negative
-- (the old system was keyed incompletely), so only a positive balance is shown, and it is never used as stock: quantities still start from the count.
-- last_supplier = the supplier on the product's latest purchase. Both are filled by scripts/stock-legacy-load.py, whose upsert refreshes only these two columns.
-- The list gains p_left (default false), so existing callers keep working. Not applied to any remote project.
-- Rollback: drop both stock_legacy_items(text,text,text,text,integer,integer,boolean), recreate the 6-argument pair and its grants from
-- 20261206170000, then drop columns legacy_balance and last_supplier.
begin;

alter table private.stock_legacy_items
  add column legacy_balance numeric(14, 3),
  add column last_supplier text check (length(btrim(last_supplier)) between 1 and 200);

drop function public.stock_legacy_items(text, text, text, text, integer, integer);
drop function private.stock_legacy_items(text, text, text, text, integer, integer);

-- One page of the picker. Last price and supplier totals only with stock.cost_view (the key is absent otherwise).
-- p_status: undecided (default; hides rows whose duplicate group already has an imported member) | imported | skipped | all.
-- p_left: only products the old system still showed a positive balance for. Counts follow kind, search and p_left, not status, so the pills
-- always add up; counts.left follows kind and search only, so the toggle can show its size before it is turned on.
create function private.stock_legacy_items(p_kind text, p_search text, p_status text, p_sort text, p_limit integer, p_offset integer,
  p_left boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_search text := nullif(lower(btrim(p_search)), '');
  v_status text := coalesce(p_status, 'undecided');
  v_sort text := coalesce(p_sort, 'most_bought');
  v_left boolean := coalesce(p_left, false);
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_cv boolean;
  v_counts jsonb;
  v_total integer;
  v_rows jsonb;
begin
  if p_kind is null or p_kind not in ('product', 'supplier') then raise exception using errcode = '22023', message = 'invalid_kind'; end if;
  if not (private.sales_allowed(case p_kind when 'product' then 'stock.product.maintain' else 'stock.supplier.maintain' end)
    and private.sales_allowed('stock.view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  if v_status not in ('undecided', 'imported', 'skipped', 'all') or v_sort not in ('most_bought', 'recent', 'name') then
    raise exception using errcode = '22023', message = 'invalid_legacy_filter';
  end if;
  v_cv := private.sales_allowed('stock.cost_view');
  with searched as (
    select i.* from private.stock_legacy_items i
    where i.kind = p_kind and (v_search is null or position(v_search in lower(i.name)) > 0
      or (i.kind = 'supplier' and position(v_search in lower(coalesce(i.tax_id, ''))) > 0))
  ),
  base as (
    select s.*, (select g.id from private.stock_legacy_items g
        where s.dup_group is not null and g.kind = s.kind and g.dup_group = s.dup_group and g.decision = 'imported'
        order by g.decided_at, g.id limit 1) as group_imported_id
    from searched s where not v_left or s.legacy_balance > 0
  ),
  classed as (
    select b.*, case when b.decision is not null then b.decision when b.group_imported_id is null then 'undecided' else 'folded' end as state from base b
  ),
  ranked as (
    select c.*, row_number() over (order by
      case when v_sort = 'most_bought' then c.times_bought end desc nulls last,
      case when v_sort in ('most_bought', 'recent') then c.last_bought end desc nulls last,
      case when v_sort = 'recent' then c.times_bought end desc nulls last,
      lower(c.name), c.id) as ord
    from classed c where v_status = 'all' or c.state = v_status
  )
  select (select count(*) from ranked),
    (select jsonb_build_object('undecided', count(*) filter (where state = 'undecided'), 'imported', count(*) filter (where state = 'imported'),
      'skipped', count(*) filter (where state = 'skipped')) from classed)
      || jsonb_build_object('left', (select count(*) from searched s where s.legacy_balance > 0)),
    coalesce((select jsonb_agg(
      jsonb_build_object('id', x.id, 'legacy_id', x.legacy_id, 'name', x.name, 'business', x.business, 'unit_label', x.unit_label,
        'times_bought', x.times_bought, 'last_bought', x.last_bought, 'dup_group', x.dup_group,
        'group_size', case when x.dup_group is null then 1 else (select count(*) from private.stock_legacy_items g where g.kind = x.kind and g.dup_group = x.dup_group) end,
        'group_imported_id', x.group_imported_id, 'decision', x.decision, 'decided_at', x.decided_at,
        'decided_by_name', (select s.full_name from public.staff s where s.id = x.decided_by), 'catalog_id', x.catalog_id,
        -- the other members of the duplicate group, so the screen can list them
        'group_members', case when x.dup_group is null then '[]'::jsonb else coalesce((select jsonb_agg(
          jsonb_build_object('id', g.id, 'name', g.name, 'unit_label', g.unit_label, 'times_bought', g.times_bought, 'last_bought', g.last_bought, 'decision', g.decision)
          order by g.times_bought desc, g.id)
          from private.stock_legacy_items g where g.kind = x.kind and g.dup_group = x.dup_group and g.id <> x.id), '[]'::jsonb) end)
      || case when x.kind = 'supplier' then jsonb_build_object('tax_id', x.tax_id, 'contact', x.contact, 'phone', x.phone, 'address', x.address)
              -- a balance at or below zero says nothing useful, so it is sent as null
              else jsonb_build_object('last_supplier', x.last_supplier, 'legacy_balance', case when x.legacy_balance > 0 then x.legacy_balance::text end) end
      || case when v_cv and x.kind = 'product' then jsonb_build_object('last_price_centi', x.last_price_centi::text)
              when v_cv then jsonb_build_object('total_cents', x.total_cents::text) else '{}'::jsonb end
      order by x.ord) from ranked x where x.ord > v_offset and x.ord <= v_offset + v_limit), '[]'::jsonb)
  into v_total, v_counts, v_rows;
  return jsonb_build_object('total_count', v_total, 'counts', v_counts, 'rows', v_rows);
end $$;

create function public.stock_legacy_items(p_kind text, p_search text, p_status text, p_sort text, p_limit integer, p_offset integer,
  p_left boolean default false)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_legacy_items(p_kind, p_search, p_status, p_sort, p_limit, p_offset, p_left) $$;

revoke all on function
  private.stock_legacy_items(text, text, text, text, integer, integer, boolean), public.stock_legacy_items(text, text, text, text, integer, integer, boolean)
  from public, anon, authenticated;
grant execute on function
  private.stock_legacy_items(text, text, text, text, integer, integer, boolean), public.stock_legacy_items(text, text, text, text, integer, integer, boolean)
  to authenticated;

commit;

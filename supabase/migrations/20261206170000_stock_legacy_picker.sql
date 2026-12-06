-- BKP Stock B16 (ADR 0074): legacy picker. Legacy products and suppliers sit in a private staging table; a person brings one in ("เอามา") or hides it ("ไม่เอา").
-- The staging table is loaded by scripts/stock-legacy-load.py (no data in this migration) and dropped at cut-over + 30 days (a separate R0 step).
-- Not applied to any remote project.
begin;

create table private.stock_legacy_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('product', 'supplier')),
  legacy_id text not null,
  name text not null check (length(btrim(name)) between 1 and 200),
  business text,
  unit_label text check (length(btrim(unit_label)) between 1 and 50),
  times_bought integer not null default 0 check (times_bought >= 0),
  last_bought date,
  last_price_centi bigint check (last_price_centi >= 0),
  total_cents bigint,
  dup_group text,
  tax_id text check (length(tax_id) <= 30),
  contact text check (length(contact) <= 200),
  phone text check (length(phone) <= 50),
  address text check (length(address) <= 500),
  decision text check (decision in ('imported', 'skipped')),
  decided_by uuid references public.staff(id),
  decided_at timestamptz,
  catalog_id uuid,
  unique (kind, legacy_id),
  -- a decision carries who and when; an import carries the catalog row
  check ((decision is null) = (decided_by is null and decided_at is null)),
  check ((decision is not distinct from 'imported') = (catalog_id is not null))
);
create index stock_legacy_items_group_idx on private.stock_legacy_items (kind, dup_group) where dup_group is not null;
alter table private.stock_legacy_items enable row level security;
revoke all on private.stock_legacy_items from public, anon, authenticated;

-- One page of the picker. Last price and supplier totals only with stock.cost_view (the key is absent otherwise).
-- p_status: undecided (default; hides rows whose duplicate group already has an imported member) | imported | skipped | all.
-- counts follow kind and search, not status, so the pills always add up.
create function private.stock_legacy_items(p_kind text, p_search text, p_status text, p_sort text, p_limit integer, p_offset integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_search text := nullif(lower(btrim(p_search)), '');
  v_status text := coalesce(p_status, 'undecided');
  v_sort text := coalesce(p_sort, 'most_bought');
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
  with base as (
    select i.*, (select g.id from private.stock_legacy_items g
        where i.dup_group is not null and g.kind = i.kind and g.dup_group = i.dup_group and g.decision = 'imported'
        order by g.decided_at, g.id limit 1) as group_imported_id
    from private.stock_legacy_items i
    where i.kind = p_kind and (v_search is null or position(v_search in lower(i.name)) > 0
      or (i.kind = 'supplier' and position(v_search in lower(coalesce(i.tax_id, ''))) > 0))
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
      'skipped', count(*) filter (where state = 'skipped')) from classed),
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
      || case when x.kind = 'supplier' then jsonb_build_object('tax_id', x.tax_id, 'contact', x.contact, 'phone', x.phone, 'address', x.address) else '{}'::jsonb end
      || case when v_cv and x.kind = 'product' then jsonb_build_object('last_price_centi', x.last_price_centi::text)
              when v_cv then jsonb_build_object('total_cents', x.total_cents::text) else '{}'::jsonb end
      order by x.ord) from ranked x where x.ord > v_offset and x.ord <= v_offset + v_limit), '[]'::jsonb)
  into v_total, v_counts, v_rows;
  return jsonb_build_object('total_count', v_total, 'counts', v_counts, 'rows', v_rows);
end $$;

-- Bring rows into the catalog. All or nothing; rows already imported are a no-op, rows marked skipped are imported.
create function private.stock_legacy_import(p_kind text, p_ids uuid[], p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_ids uuid[] := coalesce((select array_agg(distinct x order by x) from unnest(p_ids) x), '{}');
  v_payload jsonb := jsonb_build_object('kind', p_kind, 'ids', to_jsonb(v_ids));
  v_result jsonb;
  v_item private.stock_legacy_items;
  v_unit private.stock_units;
  v_catalog_id uuid;
  v_new uuid[] := '{}';
begin
  if p_kind is null or p_kind not in ('product', 'supplier') then raise exception using errcode = '22023', message = 'invalid_kind'; end if;
  if not (private.sales_allowed(case p_kind when 'product' then 'stock.product.maintain' else 'stock.supplier.maintain' end)
    and private.sales_allowed('stock.view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  v_result := private.sales_replay('stock.legacy.import', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if cardinality(v_ids) not between 1 and 200 then raise exception using errcode = '22023', message = 'invalid_legacy_selection'; end if;
  -- One import at a time per kind: the group check below reads rows another import could be changing.
  perform pg_advisory_xact_lock(hashtextextended('stock.legacy.import:' || p_kind, 0));
  perform 1 from private.stock_legacy_items where id = any(v_ids) order by id for update;
  if (select count(*) from private.stock_legacy_items where id = any(v_ids) and kind = p_kind) <> cardinality(v_ids) then
    raise exception using errcode = '22023', message = 'legacy_item_unavailable';
  end if;
  if exists (select 1 from private.stock_legacy_items where id = any(v_ids) and dup_group is not null group by dup_group having count(*) > 1) then
    raise exception using errcode = '22023', message = 'duplicate_in_group';
  end if;
  if exists (select 1 from private.stock_legacy_items s join private.stock_legacy_items g
      on g.kind = s.kind and g.dup_group = s.dup_group and g.decision = 'imported' and g.id <> s.id
    where s.id = any(v_ids)) then
    raise exception using errcode = '22023', message = 'group_already_imported';
  end if;
  for v_item in select * from private.stock_legacy_items where id = any(v_ids) and decision is distinct from 'imported' order by id loop
    if p_kind = 'product' then
      select id into v_catalog_id from private.stock_products where legacy_id = v_item.legacy_id;
      if v_catalog_id is null then
        select * into v_unit from private.stock_units where lower(btrim(label)) = lower(btrim(v_item.unit_label));
        if v_unit.id is null then
          insert into private.stock_units (label, created_by) values (btrim(v_item.unit_label), v_actor.id) returning * into v_unit;
        elsif not v_unit.is_active then
          raise exception using errcode = '22023', message = 'legacy_unit_inactive';
        end if;
        insert into private.stock_products (name, unit_id, qty_decimals, is_active, legacy_id, created_by)
        values (btrim(v_item.name), v_unit.id, 0, true, v_item.legacy_id, v_actor.id) returning id into v_catalog_id;
      end if;
    else
      select id into v_catalog_id from private.stock_suppliers where legacy_id = v_item.legacy_id;
      if v_catalog_id is null then
        insert into private.stock_suppliers (name, tax_id, contact, phone, address, legacy_id, created_by)
        values (btrim(v_item.name), nullif(btrim(v_item.tax_id), ''), nullif(btrim(v_item.contact), ''), nullif(btrim(v_item.phone), ''),
          nullif(btrim(v_item.address), ''), v_item.legacy_id, v_actor.id) returning id into v_catalog_id;
      end if;
    end if;
    update private.stock_legacy_items set decision = 'imported', decided_by = v_actor.id, decided_at = now(), catalog_id = v_catalog_id
    where id = v_item.id;
    v_new := v_new || v_catalog_id;
  end loop;
  if cardinality(v_new) > 0 then
    insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.legacy.import',
      jsonb_build_object('kind', p_kind, 'count', cardinality(v_new)));
  end if;
  return private.sales_remember('stock.legacy.import', p_request_id, v_payload,
    jsonb_build_object('imported', cardinality(v_new), 'ids', to_jsonb(v_new)));
end $$;

-- Hide rows ("ไม่เอา", p_skip true) or put them back to undecided (p_skip false). An imported row is refused: deactivate its catalog row instead.
create function private.stock_legacy_skip(p_kind text, p_ids uuid[], p_skip boolean, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_ids uuid[] := coalesce((select array_agg(distinct x order by x) from unnest(p_ids) x), '{}');
  v_payload jsonb := jsonb_build_object('kind', p_kind, 'ids', to_jsonb(v_ids), 'skip', p_skip);
  v_result jsonb;
  v_changed integer;
begin
  if p_kind is null or p_kind not in ('product', 'supplier') then raise exception using errcode = '22023', message = 'invalid_kind'; end if;
  if not (private.sales_allowed(case p_kind when 'product' then 'stock.product.maintain' else 'stock.supplier.maintain' end)
    and private.sales_allowed('stock.view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  v_result := private.sales_replay('stock.legacy.skip', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if p_skip is null or cardinality(v_ids) not between 1 and 200 then raise exception using errcode = '22023', message = 'invalid_legacy_selection'; end if;
  perform 1 from private.stock_legacy_items where id = any(v_ids) order by id for update;
  if (select count(*) from private.stock_legacy_items where id = any(v_ids) and kind = p_kind) <> cardinality(v_ids) then
    raise exception using errcode = '22023', message = 'legacy_item_unavailable';
  end if;
  if exists (select 1 from private.stock_legacy_items where id = any(v_ids) and decision = 'imported') then
    raise exception using errcode = '22023', message = 'legacy_already_imported';
  end if;
  if p_skip then
    update private.stock_legacy_items set decision = 'skipped', decided_by = v_actor.id, decided_at = now()
    where id = any(v_ids) and decision is null;
  else
    update private.stock_legacy_items set decision = null, decided_by = null, decided_at = null
    where id = any(v_ids) and decision = 'skipped';
  end if;
  get diagnostics v_changed = row_count;
  if v_changed > 0 then
    insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.legacy.skip',
      jsonb_build_object('kind', p_kind, 'count', v_changed, 'skip', p_skip));
  end if;
  return private.sales_remember('stock.legacy.skip', p_request_id, v_payload, jsonb_build_object('changed', v_changed));
end $$;

create function public.stock_legacy_items(p_kind text, p_search text, p_status text, p_sort text, p_limit integer, p_offset integer)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_legacy_items(p_kind, p_search, p_status, p_sort, p_limit, p_offset) $$;
create function public.stock_legacy_import(p_kind text, p_ids uuid[], p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_legacy_import(p_kind, p_ids, p_request_id) $$;
create function public.stock_legacy_skip(p_kind text, p_ids uuid[], p_skip boolean, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_legacy_skip(p_kind, p_ids, p_skip, p_request_id) $$;

revoke all on function
  private.stock_legacy_items(text, text, text, text, integer, integer), public.stock_legacy_items(text, text, text, text, integer, integer),
  private.stock_legacy_import(text, uuid[], uuid), public.stock_legacy_import(text, uuid[], uuid),
  private.stock_legacy_skip(text, uuid[], boolean, uuid), public.stock_legacy_skip(text, uuid[], boolean, uuid)
  from public, anon, authenticated;
grant execute on function
  private.stock_legacy_items(text, text, text, text, integer, integer), public.stock_legacy_items(text, text, text, text, integer, integer),
  private.stock_legacy_import(text, uuid[], uuid), public.stock_legacy_import(text, uuid[], uuid),
  private.stock_legacy_skip(text, uuid[], boolean, uuid), public.stock_legacy_skip(text, uuid[], boolean, uuid)
  to authenticated;

commit;

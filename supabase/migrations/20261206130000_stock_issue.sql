-- BKP Stock MVP B6 (contract-stock-mvp-2026-11-29 §1a, §7, §10; ADR 0071, ADR 0068 Decision 8): warehouse issue, stock on hand, the slip page.
-- Issue time is the moment of confirmation (no date field). Cost leaves a Lot in proportion to what is open, rounded per Lot (contract §7).
-- Not applied to any remote project.
begin;

-- Issue slips share the bill slips' tables. The source/bill check ((source = 'bill') = (bill_id is not null)) already fits 'issue' unchanged.
alter table private.stock_slips drop constraint stock_slips_source_check;
alter table private.stock_slips
  add constraint stock_slips_source_check check (source in ('bill', 'issue')),
  add column note text check (length(note) between 1 and 500);

-- p_lines: [{product_id, quantity, lot_id?}]. Lock order (contract §1a): the Project for share, then every candidate Lot by id for update.
create function private.stock_issue(p_project_id uuid, p_plot_id uuid, p_note text, p_lines jsonb, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_payload jsonb := jsonb_build_object('project_id', p_project_id, 'plot_id', p_plot_id, 'note', p_note, 'lines', p_lines);
  v_result jsonb;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_project public.projects;
  v_note text := nullif(btrim(p_note), '');
  v_line jsonb;
  v_product private.stock_products;
  v_qty text;
  v_pids uuid[] := '{}';
  v_qtys numeric[] := '{}';
  v_manual uuid[] := '{}';
  v_cand uuid[] := '{}';
  v_pid uuid;
  v_lot_id uuid;
  v_lot private.stock_lots;
  v_remaining numeric;
  v_take numeric;
  v_pre bigint;
  v_vat bigint;
  v_slip_id uuid;
  v_slip_line_id uuid;
  v_number text;
  v_no integer := 0;
  v_i integer;
  v_sum_pre bigint := 0;
  v_sum_vat bigint := 0;
begin
  if not private.sales_allowed('stock.issue') then raise exception using errcode = '42501', message = 'sales_permission_denied'; end if;
  select * into v_project from public.projects where id = p_project_id for share;
  v_result := private.sales_replay('stock.issue', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if v_project.id is null or v_project.brand <> 'BAAN_KUNAPAP' then raise exception using errcode = '42501', message = 'project_unavailable'; end if;
  -- No Executive exception here: an issue is cost on today's date, so a cancelled Project takes none (ADR 0071).
  if v_project.status <> 'active' then raise exception using errcode = '22023', message = 'project_cancelled'; end if;
  if p_plot_id is not null and not exists (select 1 from private.stock_project_plots where id = p_plot_id and project_id = v_project.id and is_active) then
    raise exception using errcode = '22023', message = 'invalid_plot';
  end if;
  if v_note is not null and length(v_note) > 500 then raise exception using errcode = '22023', message = 'invalid_note'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 100 then
    raise exception using errcode = '22023', message = 'invalid_issue_lines';
  end if;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(v_line) <> 'object' or coalesce(v_line->>'product_id', '') !~* v_uuid then raise exception using errcode = '22023', message = 'invalid_issue_lines'; end if;
    v_pid := (v_line->>'product_id')::uuid;
    select * into v_product from private.stock_products where id = v_pid;
    -- An inactive product still leaves the warehouse until its stock runs out (ADR 0071); with no stock it is simply short.
    if v_product.id is null then raise exception using errcode = '22023', message = 'invalid_issue_product'; end if;
    if v_pid = any (v_pids) then raise exception using errcode = '22023', message = 'duplicate_product'; end if;
    v_qty := v_line->>'quantity';
    if v_qty is null or v_qty !~ '^[0-9]{1,15}(\.[0-9]{1,3})?$' or v_qty::numeric <= 0
      or length(coalesce(substring(v_qty from '\.([0-9]+)$'), '')) > v_product.qty_decimals then
      raise exception using errcode = '22023', message = 'invalid_quantity';
    end if;
    v_lot_id := null;
    if v_line->>'lot_id' is not null then
      if v_line->>'lot_id' !~* v_uuid then raise exception using errcode = '22023', message = 'invalid_lot'; end if;
      v_lot_id := (v_line->>'lot_id')::uuid;
      if not exists (select 1 from private.stock_lots where id = v_lot_id and product_id = v_pid and open_qty > 0) then
        raise exception using errcode = '22023', message = 'invalid_lot';
      end if;
    end if;
    v_pids := v_pids || v_pid;
    v_qtys := v_qtys || v_qty::numeric;
    v_manual := v_manual || v_lot_id; -- null element keeps the arrays aligned
    v_cand := v_cand || coalesce(array(select id from private.stock_lots where product_id = v_pid and open_qty > 0 and (v_lot_id is null or id = v_lot_id)), '{}');
  end loop;

  -- Candidates were read unlocked; the rows are re-read below under the lock, so a Lot emptied meanwhile just counts as short.
  perform 1 from private.stock_lots where id = any (v_cand) order by id for update;

  v_number := private.sales_number('BAAN_KUNAPAP', 'RQ');
  insert into private.stock_slips (number, project_id, source, created_by, note)
  values (v_number, v_project.id, 'issue', v_actor.id, v_note) returning id into v_slip_id;

  for v_i in 1 .. cardinality(v_pids) loop
    v_remaining := v_qtys[v_i];
    for v_lot in select * from private.stock_lots
      where product_id = v_pids[v_i] and open_qty > 0 and id = any (v_cand) and (v_manual[v_i] is null or id = v_manual[v_i])
      order by fifo_at, (source <> 'opening'), id loop
      exit when v_remaining = 0;
      v_take := least(v_lot.open_qty, v_remaining);
      if v_take = v_lot.open_qty then
        v_pre := v_lot.open_pre_vat_cents;
        v_vat := v_lot.open_vat_cents;
      else
        v_pre := round(v_lot.open_pre_vat_cents::numeric * v_take / v_lot.open_qty);
        v_vat := round(v_lot.open_vat_cents::numeric * v_take / v_lot.open_qty);
      end if;
      update private.stock_lots set open_qty = open_qty - v_take, open_pre_vat_cents = open_pre_vat_cents - v_pre, open_vat_cents = open_vat_cents - v_vat
      where id = v_lot.id;
      v_no := v_no + 1;
      insert into private.stock_slip_lines (slip_id, line_no, product_id, lot_id, plot_id, quantity, pre_vat_cents, vat_cents)
      values (v_slip_id, v_no, v_pids[v_i], v_lot.id, p_plot_id, v_take, v_pre, v_vat) returning id into v_slip_line_id;
      insert into private.stock_cost_rows (project_id, plot_id, kind, pre_vat_cents, vat_cents, slip_line_id, product_id)
      values (v_project.id, p_plot_id, 'material_stock', v_pre, v_vat, v_slip_line_id, v_pids[v_i]);
      v_sum_pre := v_sum_pre + v_pre;
      v_sum_vat := v_sum_vat + v_vat;
      v_remaining := v_remaining - v_take;
    end loop;
    if v_remaining > 0 then raise exception using errcode = '22023', message = 'insufficient_stock', detail = v_pids[v_i]::text; end if;
  end loop;

  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.issue',
    jsonb_build_object('entity', 'slip', 'entity_id', v_slip_id, 'number', v_number, 'project_id', v_project.id, 'plot_id', p_plot_id,
      'line_count', v_no, 'pre_vat_total', v_sum_pre::text, 'vat_total', v_sum_vat::text));
  return private.sales_remember('stock.issue', p_request_id, v_payload, jsonb_build_object('id', v_slip_id, 'number', v_number));
end $$;

-- Per active product, plus inactive ones that still hold stock (ADR 0071): open quantity and, with stock.cost_view, its pre-VAT value. total_count / total_value cover the filtered / whole warehouse.
create function private.stock_on_hand(p_search text, p_in_stock boolean, p_limit integer, p_offset integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_cv boolean;
  v_search text := nullif(lower(btrim(p_search)), '');
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_rows jsonb;
  v_count integer;
  v_total bigint;
begin
  if not private.sales_allowed('stock.view') then raise exception using errcode = '42501', message = 'sales_permission_denied'; end if;
  v_cv := private.sales_allowed('stock.cost_view');
  with agg as (
    select p.id, p.name, u.label as unit, p.qty_decimals, p.is_active, coalesce(sum(l.open_qty), 0) as qty, count(l.id) filter (where l.open_qty > 0) as lots,
      max(l.fifo_at) filter (where l.open_qty > 0) as last_received_at, coalesce(sum(l.open_pre_vat_cents), 0) as value
    from private.stock_products p join private.stock_units u on u.id = p.unit_id left join private.stock_lots l on l.product_id = p.id
    where v_search is null or position(v_search in lower(p.name)) > 0
    group by p.id, u.label),
  picked as (select * from agg where (is_active or qty > 0) and (p_in_stock is null or (p_in_stock and qty > 0) or (not p_in_stock and qty = 0)))
  select (select count(*) from picked),
    coalesce((select jsonb_agg(
      jsonb_build_object('id', x.id, 'name', x.name, 'unit', x.unit, 'qty_decimals', x.qty_decimals, 'is_active', x.is_active, 'qty', x.qty::text, 'lots', x.lots,
        'last_received_at', x.last_received_at)
      || case when v_cv then jsonb_build_object('value_pre_vat_cents', x.value::text) else '{}'::jsonb end order by x.name, x.id)
      from (select * from picked order by name, id limit v_limit offset v_offset) x), '[]'::jsonb)
  into v_count, v_rows;
  select coalesce(sum(open_pre_vat_cents), 0) into v_total from private.stock_lots;
  return jsonb_build_object('total_count', v_count, 'rows', v_rows)
    || case when v_cv then jsonb_build_object('total_value_pre_vat_cents', v_total::text) else '{}'::jsonb end;
end $$;

-- Open Lots in the order an issue takes them. A null product returns every product's (the issue form needs all of them at once).
-- shortcut: no cap on the all-products read; add paging when the Lot count makes the issue page slow.
create function private.stock_open_lots(p_product_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_cv boolean;
begin
  if not private.sales_allowed('stock.view') then raise exception using errcode = '42501', message = 'sales_permission_denied'; end if;
  v_cv := private.sales_allowed('stock.cost_view');
  return coalesce((select jsonb_agg(
      jsonb_build_object('id', l.id, 'product_id', l.product_id, 'source', l.source, 'doc_number', coalesce(o.number, b.number), 'fifo_at', l.fifo_at,
        'quantity', l.quantity::text, 'open_qty', l.open_qty::text)
      || case when v_cv then jsonb_build_object('unit_cost_pre_vat_cents', round(l.open_pre_vat_cents::numeric / l.open_qty)::text) else '{}'::jsonb end
      order by l.product_id, l.fifo_at, (l.source <> 'opening'), l.id)
    from private.stock_lots l
      left join private.stock_opening_lines ol on ol.id = l.opening_line_id left join private.stock_openings o on o.id = ol.opening_id
      left join private.stock_bill_lines bl on bl.id = l.bill_line_id left join private.stock_bills b on b.id = bl.bill_id
    where l.open_qty > 0 and (p_product_id is null or l.product_id = p_product_id)), '[]'::jsonb);
end $$;

-- One slip (issue or bill auto slip). Amounts only with stock.cost_view.
create function private.stock_slip(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_slip private.stock_slips;
  v_cv boolean;
  v_pre bigint;
  v_vat bigint;
  v_lines jsonb;
  v_head jsonb;
begin
  if not private.sales_allowed('stock.view') then raise exception using errcode = '42501', message = 'sales_permission_denied'; end if;
  v_cv := private.sales_allowed('stock.cost_view');
  select * into v_slip from private.stock_slips where id = p_id;
  if v_slip.id is null then raise exception using errcode = '42501', message = 'slip_unavailable'; end if;

  select coalesce(jsonb_agg(
      jsonb_build_object('line_no', sl.line_no, 'product_name', p.name, 'unit_label', u.label, 'qty_decimals', p.qty_decimals, 'quantity', sl.quantity::text,
        'lot_doc_number', coalesce(o.number, b.number), 'plot_name', pl.name)
      || case when v_cv then jsonb_build_object('pre_vat_cents', sl.pre_vat_cents::text, 'vat_cents', sl.vat_cents::text) else '{}'::jsonb end
      order by sl.line_no), '[]'::jsonb),
    coalesce(sum(sl.pre_vat_cents), 0), coalesce(sum(sl.vat_cents), 0)
  into v_lines, v_pre, v_vat
  from private.stock_slip_lines sl join private.stock_products p on p.id = sl.product_id join private.stock_units u on u.id = p.unit_id
    join private.stock_lots lo on lo.id = sl.lot_id
    left join private.stock_opening_lines ol on ol.id = lo.opening_line_id left join private.stock_openings o on o.id = ol.opening_id
    left join private.stock_bill_lines bl on bl.id = lo.bill_line_id left join private.stock_bills b on b.id = bl.bill_id
    left join private.stock_project_plots pl on pl.id = sl.plot_id
  where sl.slip_id = v_slip.id;

  v_head := jsonb_build_object('id', v_slip.id, 'number', v_slip.number, 'source', v_slip.source, 'note', v_slip.note,
    'project_id', v_slip.project_id, 'project_code', (select code from public.projects where id = v_slip.project_id),
    'site_name', (select site_name from public.projects where id = v_slip.project_id),
    'bill_id', v_slip.bill_id, 'bill_number', (select number from private.stock_bills where id = v_slip.bill_id),
    'created_at', v_slip.created_at, 'created_by_name', (select full_name from public.staff where id = v_slip.created_by),
    'reversed_at', v_slip.reversed_at, 'reversed_by_name', (select full_name from public.staff where id = v_slip.reversed_by),
    'reversal_reason', v_slip.reversal_reason);
  if v_cv then v_head := v_head || jsonb_build_object('totals', jsonb_build_object('pre_vat_cents', v_pre::text, 'vat_cents', v_vat::text)); end if;
  return v_head || jsonb_build_object('lines', v_lines);
end $$;

-- B6 adds the dependent_issues refusal; the rest is the B8 body. Lock order (contract §1a): settings row (serialises confirmations), the draft, the count being replaced, its Lots by id.
create or replace function private.stock_confirm_opening(p_id uuid, p_version bigint, p_replaces_opening_id uuid, p_reason text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_settings private.stock_settings;
  v_opening private.stock_openings;
  v_old private.stock_openings;
  v_reason text := btrim(p_reason);
  v_payload jsonb := jsonb_build_object('id', p_id, 'version', p_version, 'replaces', p_replaces_opening_id, 'reason', p_reason);
  v_result jsonb;
  v_number text;
  v_count integer;
  v_pre numeric;
  v_vat numeric;
begin
  if v_actor.role <> 'executive' then raise exception using errcode = '42501', message = 'executive_required'; end if;
  select * into v_settings from private.stock_settings for update;
  select * into v_opening from private.stock_openings where id = p_id for update;
  if v_opening.id is null then raise exception using errcode = '42501', message = 'opening_unavailable'; end if;
  v_result := private.sales_replay('stock.opening.confirm', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if v_opening.state <> 'draft' then raise exception using errcode = '22023', message = 'opening_not_draft'; end if;
  if p_version is distinct from v_opening.version then raise exception using errcode = 'PT409', message = 'stale_opening'; end if;
  if v_settings.cutover_date is null then raise exception using errcode = '22023', message = 'cutover_required'; end if;
  if exists (select 1 from private.stock_opening_lines where opening_id = v_opening.id and pre_vat_cents is null) then
    raise exception using errcode = '22023', message = 'missing_cost';
  end if;

  select * into v_old from private.stock_openings where state = 'confirmed' and reversed_at is null for update;
  if v_old.id is not null then
    if p_replaces_opening_id is distinct from v_old.id then raise exception using errcode = '22023', message = 'opening_exists'; end if;
    if v_reason is null or length(v_reason) not between 1 and 500 then raise exception using errcode = '22023', message = 'invalid_reason'; end if;
    perform 1 from private.stock_lots where opening_line_id in (select id from private.stock_opening_lines where opening_id = v_old.id) order by id for update;
    -- ADR 0068 Decision 8 (B6): a count with an issued Lot cannot be replaced.
    if exists (select 1 from private.stock_lots where opening_line_id in (select id from private.stock_opening_lines where opening_id = v_old.id)
      and open_qty < quantity) then
      raise exception using errcode = '22023', message = 'dependent_issues';
    end if;
    update private.stock_openings set reversed_at = now(), reversed_by = v_actor.id, reversal_reason = v_reason where id = v_old.id;
    update private.stock_lots set open_qty = 0, open_pre_vat_cents = 0, open_vat_cents = 0
    where opening_line_id in (select id from private.stock_opening_lines where opening_id = v_old.id);
    insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.opening.reverse',
      jsonb_build_object('entity', 'opening', 'entity_id', v_old.id, 'number', v_old.number, 'reason', v_reason, 'replaced_by', v_opening.id));
  elsif p_replaces_opening_id is not null then
    raise exception using errcode = '22023', message = 'invalid_replacement';
  end if;

  v_number := private.sales_number('BAAN_KUNAPAP', 'OB');
  update private.stock_openings set state = 'confirmed', number = v_number, confirmed_by = v_actor.id, confirmed_at = now(),
    replaces_opening_id = v_old.id, version = version + 1 where id = v_opening.id returning * into v_opening;
  insert into private.stock_lots (product_id, source, opening_line_id, quantity, pre_vat_cents, vat_cents,
    open_qty, open_pre_vat_cents, open_vat_cents, fifo_at)
  select l.product_id, 'opening', l.id, l.quantity, l.pre_vat_cents, l.vat_cents, l.quantity, l.pre_vat_cents, l.vat_cents,
    v_settings.cutover_date::timestamp at time zone 'Asia/Bangkok'
  from private.stock_opening_lines l where l.opening_id = v_opening.id order by l.line_no;
  update private.stock_settings set opening_confirmed_at = now(), cutover_locked_at = coalesce(cutover_locked_at, now()), version = version + 1
    where id; -- PostgREST sessions load safeupdate, which refuses an UPDATE without WHERE.

  select count(*), coalesce(sum(pre_vat_cents), 0), coalesce(sum(vat_cents), 0) into v_count, v_pre, v_vat
  from private.stock_opening_lines where opening_id = v_opening.id;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.opening.confirm',
    jsonb_build_object('entity', 'opening', 'entity_id', v_opening.id, 'number', v_number, 'line_count', v_count,
      'pre_vat_total', v_pre::text, 'vat_total', v_vat::text, 'replaced_id', v_old.id));
  return private.sales_remember('stock.opening.confirm', p_request_id, v_payload, jsonb_build_object('id', v_opening.id, 'number', v_number));
end $$;

create function public.stock_issue(p_project_id uuid, p_plot_id uuid, p_note text, p_lines jsonb, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_issue(p_project_id, p_plot_id, p_note, p_lines, p_request_id) $$;
create function public.stock_on_hand(p_search text, p_in_stock boolean, p_limit integer, p_offset integer)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_on_hand(p_search, p_in_stock, p_limit, p_offset) $$;
create function public.stock_open_lots(p_product_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_open_lots(p_product_id) $$;
create function public.stock_slip(p_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_slip(p_id) $$;

revoke all on function
  private.stock_issue(uuid, uuid, text, jsonb, uuid), public.stock_issue(uuid, uuid, text, jsonb, uuid),
  private.stock_on_hand(text, boolean, integer, integer), public.stock_on_hand(text, boolean, integer, integer),
  private.stock_open_lots(uuid), public.stock_open_lots(uuid),
  private.stock_slip(uuid), public.stock_slip(uuid)
  from public, anon, authenticated;
grant execute on function
  private.stock_issue(uuid, uuid, text, jsonb, uuid), public.stock_issue(uuid, uuid, text, jsonb, uuid),
  private.stock_on_hand(text, boolean, integer, integer), public.stock_on_hand(text, boolean, integer, integer),
  private.stock_open_lots(uuid), public.stock_open_lots(uuid),
  private.stock_slip(uuid), public.stock_slip(uuid)
  to authenticated;

commit;

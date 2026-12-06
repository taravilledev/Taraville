-- BKP Stock MVP B7 (contract-stock-mvp-2026-11-29 §1a, §7, §8.2, §9; ADR 0068 Decision 8, ADR 0070, ADR 0071): Executive reversals of an issue slip, a purchase bill and an opening count.
-- A reversal never deletes: the document keeps its number and gets reversed_at/by/reason; Lots go back (issue) or to zero (bill, opening); cost rows are cancelled by negative rows.
-- Allowed on a cancelled Project (a correction, not a new issue). cutover_locked_at is never cleared. Not applied to any remote project.
begin;

-- A negative cost row points at the row it cancels, so one row is cancelled at most once. B10 sums every row, so a reversed document nets to zero.
alter table private.stock_cost_rows add column reverses_id uuid unique references private.stock_cost_rows(id);

-- Raises dependent_issues while a non-reversed warehouse issue still draws on any of these Lots. detail = slip numbers, hint = their ids (same order), comma separated.
create function private.stock_refuse_dependent_issues(p_lot_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_numbers text;
  v_ids text;
begin
  select string_agg(d.number, ',' order by d.number), string_agg(d.id::text, ',' order by d.number) into v_numbers, v_ids
  from (select distinct s.id, s.number from private.stock_slips s join private.stock_slip_lines sl on sl.slip_id = s.id
    where s.source = 'issue' and s.reversed_at is null and sl.lot_id = any (p_lot_ids)) d;
  if v_numbers is not null then
    raise exception using errcode = '22023', message = 'dependent_issues', detail = v_numbers, hint = v_ids;
  end if;
end $$;

-- Lock order (contract §1a): the slip's Project for share (id read first, then locked), the slip, its Lots by id.
create function private.stock_reverse_issue(p_slip_id uuid, p_reason text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_slip private.stock_slips;
  v_project_id uuid;
  v_reason text := nullif(btrim(p_reason), '');
  v_payload jsonb := jsonb_build_object('id', p_slip_id, 'reason', p_reason);
  v_result jsonb;
  v_line private.stock_slip_lines;
  v_lot private.stock_lots;
  v_pre bigint;
  v_vat bigint;
begin
  if v_actor.role <> 'executive' then raise exception using errcode = '42501', message = 'executive_required'; end if;
  select project_id into v_project_id from private.stock_slips where id = p_slip_id;
  perform 1 from public.projects where id = v_project_id for share;
  select * into v_slip from private.stock_slips where id = p_slip_id for update;
  v_result := private.sales_replay('stock.issue.reverse', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if v_slip.id is null or v_slip.project_id <> v_project_id then raise exception using errcode = '42501', message = 'slip_unavailable'; end if;
  if v_slip.source = 'bill' then raise exception using errcode = '22023', message = 'auto_slip_with_bill'; end if;
  if v_slip.reversed_at is not null then raise exception using errcode = '22023', message = 'already_reversed'; end if;
  if v_reason is null or length(v_reason) > 500 then raise exception using errcode = '22023', message = 'invalid_reason'; end if;

  perform 1 from private.stock_lots where id in (select lot_id from private.stock_slip_lines where slip_id = v_slip.id) order by id for update;
  for v_line in select * from private.stock_slip_lines where slip_id = v_slip.id order by line_no loop
    select * into v_lot from private.stock_lots where id = v_line.lot_id;
    -- Never above the Lot's own totals; a Lot already at its totals means the data is not what this slip says.
    if v_lot.open_qty + v_line.quantity > v_lot.quantity or v_lot.open_pre_vat_cents + v_line.pre_vat_cents > v_lot.pre_vat_cents
      or v_lot.open_vat_cents + v_line.vat_cents > v_lot.vat_cents then
      raise exception using errcode = '22023', message = 'reversal_exceeds_lot';
    end if;
    update private.stock_lots set open_qty = open_qty + v_line.quantity, open_pre_vat_cents = open_pre_vat_cents + v_line.pre_vat_cents,
      open_vat_cents = open_vat_cents + v_line.vat_cents where id = v_lot.id;
  end loop;

  insert into private.stock_cost_rows (project_id, plot_id, kind, pre_vat_cents, vat_cents, bill_id, bill_line_id, slip_line_id, product_id, expense_category_id, reverses_id)
  select project_id, plot_id, kind, -pre_vat_cents, -vat_cents, bill_id, bill_line_id, slip_line_id, product_id, expense_category_id, id
  from private.stock_cost_rows
  where slip_line_id in (select id from private.stock_slip_lines where slip_id = v_slip.id) and reverses_id is null;
  update private.stock_slips set reversed_at = now(), reversed_by = v_actor.id, reversal_reason = v_reason where id = v_slip.id;

  select coalesce(sum(pre_vat_cents), 0), coalesce(sum(vat_cents), 0) into v_pre, v_vat from private.stock_slip_lines where slip_id = v_slip.id;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.issue.reverse',
    jsonb_build_object('entity', 'slip', 'entity_id', v_slip.id, 'number', v_slip.number, 'project_id', v_slip.project_id, 'reason', v_reason,
      'pre_vat_total', v_pre::text, 'vat_total', v_vat::text));
  return private.sales_remember('stock.issue.reverse', p_request_id, v_payload, jsonb_build_object('id', v_slip.id, 'number', v_slip.number));
end $$;

-- Lock order (contract §1a): the Projects of its lines (and so of its auto slips) for share, the bill, its auto slips, its Lots by id.
create function private.stock_reverse_bill(p_bill_id uuid, p_reason text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_bill private.stock_bills;
  v_pids uuid[];
  v_pids_now uuid[];
  v_lots uuid[];
  v_reason text := nullif(btrim(p_reason), '');
  v_payload jsonb := jsonb_build_object('id', p_bill_id, 'reason', p_reason);
  v_result jsonb;
  v_slips integer;
  v_rows integer;
begin
  if v_actor.role <> 'executive' then raise exception using errcode = '42501', message = 'executive_required'; end if;
  select coalesce(array_agg(distinct project_id order by project_id), '{}') into v_pids
  from private.stock_bill_lines where bill_id = p_bill_id and project_id is not null;
  perform 1 from public.projects where id = any (v_pids) order by id for share;
  select * into v_bill from private.stock_bills where id = p_bill_id for update;
  v_result := private.sales_replay('stock.bill.reverse', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if v_bill.id is null then raise exception using errcode = '42501', message = 'bill_unavailable'; end if;
  select coalesce(array_agg(distinct project_id order by project_id), '{}') into v_pids_now
  from private.stock_bill_lines where bill_id = p_bill_id and project_id is not null;
  if v_pids_now is distinct from v_pids then raise exception using errcode = 'PT409', message = 'stale_bill'; end if;
  if v_bill.state <> 'confirmed' then raise exception using errcode = '22023', message = 'bill_not_confirmed'; end if;
  if v_bill.reversed_at is not null then raise exception using errcode = '22023', message = 'already_reversed'; end if;
  if v_reason is null or length(v_reason) > 500 then raise exception using errcode = '22023', message = 'invalid_reason'; end if;

  perform 1 from private.stock_slips where bill_id = v_bill.id order by id for update;
  select coalesce(array_agg(id order by id), '{}') into v_lots from private.stock_lots
  where bill_line_id in (select id from private.stock_bill_lines where bill_id = v_bill.id);
  perform 1 from private.stock_lots where id = any (v_lots) order by id for update;
  -- Only separate warehouse issues block it: the bill's own auto slips (source 'bill') go with it.
  perform private.stock_refuse_dependent_issues(v_lots);

  update private.stock_slips set reversed_at = now(), reversed_by = v_actor.id, reversal_reason = v_reason where bill_id = v_bill.id and reversed_at is null;
  get diagnostics v_slips = row_count;
  update private.stock_lots set open_qty = 0, open_pre_vat_cents = 0, open_vat_cents = 0 where id = any (v_lots);
  -- Every cost row of the bill carries bill_id (material, expense, discount and the auto slips' material rows), so this one statement cancels each exactly once.
  insert into private.stock_cost_rows (project_id, plot_id, kind, pre_vat_cents, vat_cents, bill_id, bill_line_id, slip_line_id, product_id, expense_category_id, reverses_id)
  select project_id, plot_id, kind, -pre_vat_cents, -vat_cents, bill_id, bill_line_id, slip_line_id, product_id, expense_category_id, id
  from private.stock_cost_rows where bill_id = v_bill.id and reverses_id is null;
  get diagnostics v_rows = row_count;
  update private.stock_bills set reversed_at = now(), reversed_by = v_actor.id, reversal_reason = v_reason where id = v_bill.id;

  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.bill.reverse',
    jsonb_build_object('entity', 'bill', 'entity_id', v_bill.id, 'number', v_bill.number, 'supplier_id', v_bill.supplier_id, 'reason', v_reason,
      'slips', v_slips, 'lots', cardinality(v_lots), 'cost_rows', v_rows));
  return private.sales_remember('stock.bill.reverse', p_request_id, v_payload, jsonb_build_object('id', v_bill.id, 'number', v_bill.number));
end $$;

-- Lock order (contract §1a): the settings row (as stock_confirm_opening), the count, its Lots by id.
create function private.stock_reverse_opening(p_opening_id uuid, p_reason text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_settings private.stock_settings;
  v_opening private.stock_openings;
  v_lots uuid[];
  v_reason text := nullif(btrim(p_reason), '');
  v_payload jsonb := jsonb_build_object('id', p_opening_id, 'reason', p_reason);
  v_result jsonb;
  v_cleared boolean := false;
begin
  if v_actor.role <> 'executive' then raise exception using errcode = '42501', message = 'executive_required'; end if;
  select * into v_settings from private.stock_settings for update;
  select * into v_opening from private.stock_openings where id = p_opening_id for update;
  v_result := private.sales_replay('stock.opening.reverse', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if v_opening.id is null then raise exception using errcode = '42501', message = 'opening_unavailable'; end if;
  if v_opening.state <> 'confirmed' then raise exception using errcode = '22023', message = 'opening_not_confirmed'; end if;
  if v_opening.reversed_at is not null then raise exception using errcode = '22023', message = 'already_reversed'; end if;
  if v_reason is null or length(v_reason) > 500 then raise exception using errcode = '22023', message = 'invalid_reason'; end if;

  select coalesce(array_agg(id order by id), '{}') into v_lots from private.stock_lots
  where opening_line_id in (select id from private.stock_opening_lines where opening_id = v_opening.id);
  perform 1 from private.stock_lots where id = any (v_lots) order by id for update;
  perform private.stock_refuse_dependent_issues(v_lots);

  update private.stock_openings set reversed_at = now(), reversed_by = v_actor.id, reversal_reason = v_reason where id = v_opening.id;
  update private.stock_lots set open_qty = 0, open_pre_vat_cents = 0, open_vat_cents = 0 where id = any (v_lots);
  -- Bills and issues stop only if this was the last confirmed count. cutover_locked_at stays (contract §9).
  if not exists (select 1 from private.stock_openings where state = 'confirmed' and reversed_at is null) then
    update private.stock_settings set opening_confirmed_at = null, version = version + 1 where id; -- PostgREST sessions load safeupdate: WHERE needed.
    v_cleared := true;
  end if;

  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.opening.reverse',
    jsonb_build_object('entity', 'opening', 'entity_id', v_opening.id, 'number', v_opening.number, 'reason', v_reason,
      'lots', cardinality(v_lots), 'opening_cleared', v_cleared));
  return private.sales_remember('stock.opening.reverse', p_request_id, v_payload, jsonb_build_object('id', v_opening.id, 'number', v_opening.number));
end $$;

-- Read shapes (create or replace; bodies are the current ones with the reversal fields added).
create or replace function private.stock_bills(p_month date, p_search text, p_supplier_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_cv boolean;
  v_search text := nullif(lower(btrim(p_search)), '');
  v_from date := date_trunc('month', p_month)::date;
begin
  if not private.sales_allowed('stock.view') then raise exception using errcode = '42501', message = 'sales_permission_denied'; end if;
  v_cv := private.sales_allowed('stock.cost_view');
  return jsonb_build_object(
    'opening_confirmed', (select opening_confirmed_at is not null from private.stock_settings),
    'bills', coalesce((select jsonb_agg(
      jsonb_build_object('id', x.id, 'number', x.number,
        'state', case when x.reversed_at is not null then 'reversed' else x.state end,
        'bill_date', x.bill_date, 'supplier_id', x.supplier_id, 'supplier_name', x.supplier_name, 'supplier_bill_no', x.supplier_bill_no,
        'warehouse_line_count', (select count(*) from private.stock_bill_lines l where l.bill_id = x.id and l.project_id is null),
        'project_codes', coalesce((select jsonb_agg(c.code order by c.code) from
          (select distinct pr.code from private.stock_bill_lines l join public.projects pr on pr.id = l.project_id where l.bill_id = x.id) c), '[]'::jsonb),
        'vat_mode', x.vat_mode, 'duplicate_acknowledged', x.duplicate_acknowledged, 'created_by_name', x.created_by_name,
        'reversed_at', x.reversed_at)
      || case when v_cv then jsonb_build_object('total_cents',
        ((select coalesce(sum(l.pre_vat_cents), 0) from private.stock_bill_lines l where l.bill_id = x.id) + x.invoice_vat_cents)::text) else '{}'::jsonb end
      order by x.sort_date desc, x.created_at desc, x.id)
      from (select b.*, s.name as supplier_name, st.full_name as created_by_name,
          coalesce(b.bill_date, (b.created_at at time zone 'Asia/Bangkok')::date) as sort_date
        from private.stock_bills b left join private.stock_suppliers s on s.id = b.supplier_id left join public.staff st on st.id = b.created_by
        where (p_supplier_id is null or b.supplier_id = p_supplier_id)
          and (p_month is null or (coalesce(b.bill_date, (b.created_at at time zone 'Asia/Bangkok')::date) >= v_from
            and coalesce(b.bill_date, (b.created_at at time zone 'Asia/Bangkok')::date) < (v_from + interval '1 month')::date))
          and (v_search is null or position(v_search in lower(coalesce(b.number, ''))) > 0 or position(v_search in lower(coalesce(s.name, ''))) > 0
            or position(v_search in lower(coalesce(b.supplier_bill_no, ''))) > 0)
        order by coalesce(b.bill_date, (b.created_at at time zone 'Asia/Bangkok')::date) desc, b.created_at desc, b.id limit 500) x), '[]'::jsonb));
end $$;

create or replace function private.stock_bill(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_bill private.stock_bills;
  v_cv boolean;
  v_rate integer;
  v_mode text;
  v_lines jsonb;
  v_totals jsonb := 'null'::jsonb;
  v_effects jsonb := 'null'::jsonb;
  v_pre bigint;
  v_vat bigint;
  v_computed bigint;
  v_head jsonb;
  v_files jsonb := '[]'::jsonb;
  v_can_attach boolean := false;
  v_can_detach boolean := false;
begin
  if not private.sales_allowed('stock.view') then raise exception using errcode = '42501', message = 'sales_permission_denied'; end if;
  v_cv := private.sales_allowed('stock.cost_view');
  select * into v_bill from private.stock_bills where id = p_id;
  if v_bill.id is null then raise exception using errcode = '42501', message = 'bill_unavailable'; end if;
  v_rate := coalesce(v_bill.vat_rate_bp, (select vat_rate_bp from private.stock_settings));
  v_mode := coalesce(v_bill.vat_mode, 'none');

  select coalesce(jsonb_agg(
    jsonb_build_object('id', l.id, 'line_no', l.line_no, 'kind', l.kind, 'product_id', l.product_id, 'product_name', p.name, 'unit_label', u.label,
      'qty_decimals', p.qty_decimals, 'expense_category_id', l.expense_category_id, 'expense_category_label', c.label,
      'quantity', l.quantity::text, 'project_id', l.project_id, 'project_code', pr.code, 'project_name', pr.site_name,
      'plot_id', l.plot_id, 'plot_name', pl.name, 'posting', l.posting, 'exclusion_override_reason', l.exclusion_override_reason)
    || case when v_cv then jsonb_build_object('unit_price_centi', l.unit_price_centi::text, 'discount_cents', l.discount_cents::text,
      'line_cents', l.line_cents::text, 'pre_vat_cents', l.pre_vat_cents::text, 'vat_cents', l.vat_cents::text) else '{}'::jsonb end
    order by l.line_no), '[]'::jsonb) into v_lines
  from private.stock_bill_lines l
    left join private.stock_products p on p.id = l.product_id left join private.stock_units u on u.id = p.unit_id
    left join private.stock_expense_categories c on c.id = l.expense_category_id
    left join public.projects pr on pr.id = l.project_id left join private.stock_project_plots pl on pl.id = l.plot_id
  where l.bill_id = v_bill.id;

  if v_cv then
    select coalesce(sum(pre_vat_cents), 0), coalesce(sum(vat_cents), 0),
      coalesce(sum(case v_mode when 'added' then round(line_cents::numeric * v_rate / 10000)
        when 'included' then round(line_cents::numeric * v_rate / (10000 + v_rate)) else 0 end), 0)::bigint
    into v_pre, v_vat, v_computed from private.stock_bill_lines where bill_id = v_bill.id;
    v_totals := jsonb_build_object('pre_vat_cents', v_pre::text, 'vat_cents', v_vat::text, 'computed_vat_cents', v_computed::text,
      'invoice_vat_cents', v_bill.invoice_vat_cents::text, 'difference_cents', (v_bill.invoice_vat_cents - v_computed)::text,
      'total_cents', (v_pre + v_bill.invoice_vat_cents)::text);
  end if;

  if v_bill.state = 'confirmed' then
    v_effects := jsonb_build_object(
      'lots', coalesce((select jsonb_agg(jsonb_build_object('id', lo.id, 'line_no', bl.line_no, 'product_name', p.name, 'unit_label', u.label,
          'qty_decimals', p.qty_decimals, 'quantity', lo.quantity::text, 'project_code', pr.code)
        || case when v_cv then jsonb_build_object('pre_vat_cents', lo.pre_vat_cents::text, 'vat_cents', lo.vat_cents::text) else '{}'::jsonb end
        order by bl.line_no)
        from private.stock_lots lo join private.stock_bill_lines bl on bl.id = lo.bill_line_id
          join private.stock_products p on p.id = lo.product_id join private.stock_units u on u.id = p.unit_id
          left join public.projects pr on pr.id = bl.project_id where bl.bill_id = v_bill.id), '[]'::jsonb),
      'slips', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'number', s.number, 'project_id', s.project_id, 'project_code', pr.code,
          'lines', coalesce((select jsonb_agg(jsonb_build_object('product_name', p.name, 'unit_label', u.label, 'qty_decimals', p.qty_decimals,
              'quantity', sl.quantity::text)
            || case when v_cv then jsonb_build_object('pre_vat_cents', sl.pre_vat_cents::text, 'vat_cents', sl.vat_cents::text) else '{}'::jsonb end
            order by sl.line_no)
            from private.stock_slip_lines sl join private.stock_products p on p.id = sl.product_id join private.stock_units u on u.id = p.unit_id
            where sl.slip_id = s.id), '[]'::jsonb)) order by s.number)
        from private.stock_slips s join public.projects pr on pr.id = s.project_id where s.bill_id = v_bill.id), '[]'::jsonb),
      'costs', case when v_cv then coalesce((select jsonb_agg(jsonb_build_object('project_id', g.project_id, 'project_code', g.code,
          'pre_vat_cents', g.pre::text, 'vat_cents', g.vat::text) order by g.code nulls first)
        from (select cr.project_id, pr.code, sum(cr.pre_vat_cents) as pre, sum(cr.vat_cents) as vat
          from private.stock_cost_rows cr left join public.projects pr on pr.id = cr.project_id where cr.bill_id = v_bill.id
          group by cr.project_id, pr.code) g), '[]'::jsonb) else '[]'::jsonb end);
  end if;

  if v_cv then
    select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'path', f.path, 'mime', f.mime, 'size_bytes', f.size_bytes, 'attached_at', f.attached_at,
      'attached_by_name', s.full_name) order by f.attached_at, f.id), '[]'::jsonb) into v_files
    from private.stock_bill_files f left join public.staff s on s.id = f.attached_by where f.bill_id = v_bill.id and f.detached_at is null;
    v_can_attach := v_bill.reversed_at is null and private.sales_allowed('stock.receive');
    v_can_detach := v_can_attach and (v_bill.state = 'draft' or v_actor.role = 'executive');
  end if;

  v_head := jsonb_build_object('id', v_bill.id, 'number', v_bill.number, 'version', v_bill.version,
    'state', case when v_bill.reversed_at is not null then 'reversed' else v_bill.state end,
    'bill_date', v_bill.bill_date, 'supplier_id', v_bill.supplier_id,
    'supplier_name', (select name from private.stock_suppliers where id = v_bill.supplier_id),
    'supplier_bill_no', v_bill.supplier_bill_no, 'vat_mode', v_bill.vat_mode, 'vat_rate_bp', v_rate,
    'duplicate_acknowledged', v_bill.duplicate_acknowledged, 'late_post_reason', v_bill.late_post_reason,
    'created_by_name', (select full_name from public.staff where id = v_bill.created_by), 'created_at', v_bill.created_at,
    'confirmed_by_name', (select full_name from public.staff where id = v_bill.confirmed_by), 'confirmed_at', v_bill.confirmed_at,
    'cutover_date', (select cutover_date from private.stock_settings),
    'reversed_at', v_bill.reversed_at, 'reversed_by_name', (select full_name from public.staff where id = v_bill.reversed_by),
    'reversal_reason', v_bill.reversal_reason,
    'can_reverse', v_actor.role = 'executive' and v_bill.state = 'confirmed' and v_bill.reversed_at is null);
  if v_cv then v_head := v_head || jsonb_build_object('invoice_vat_cents', v_bill.invoice_vat_cents::text); end if;
  return v_head || jsonb_build_object('lines', v_lines, 'totals', v_totals, 'effects', v_effects,
    'files', v_files, 'can_attach', v_can_attach, 'can_detach', v_can_detach);
end $$;

create or replace function private.stock_slip(p_id uuid)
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
    'reversal_reason', v_slip.reversal_reason,
    'can_reverse', v_actor.role = 'executive' and v_slip.source = 'issue' and v_slip.reversed_at is null);
  if v_cv then v_head := v_head || jsonb_build_object('totals', jsonb_build_object('pre_vat_cents', v_pre::text, 'vat_cents', v_vat::text)); end if;
  return v_head || jsonb_build_object('lines', v_lines);
end $$;

create or replace function private.stock_opening_json(p_id uuid) returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', o.id, 'number', o.number, 'version', o.version, 'confirmed_at', o.confirmed_at, 'confirmed_by_name', s.full_name,
    'reversed_at', o.reversed_at, 'reversed_by_name', (select full_name from public.staff where id = o.reversed_by), 'reversal_reason', o.reversal_reason,
    'can_reverse', o.state = 'confirmed' and o.reversed_at is null,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('product_id', l.product_id, 'product_name', p.name, 'unit_label', u.label,
        'qty_decimals', p.qty_decimals, 'quantity', l.quantity::text, 'pre_vat_cents', l.pre_vat_cents::text, 'vat_cents', l.vat_cents::text)
        order by l.line_no)
      from private.stock_opening_lines l join private.stock_products p on p.id = l.product_id join private.stock_units u on u.id = p.unit_id
      where l.opening_id = o.id), '[]'::jsonb),
    'line_count', (select count(*) from private.stock_opening_lines l where l.opening_id = o.id),
    'pre_vat_total', (select coalesce(sum(l.pre_vat_cents), 0)::text from private.stock_opening_lines l where l.opening_id = o.id),
    'vat_total', (select coalesce(sum(l.vat_cents), 0)::text from private.stock_opening_lines l where l.opening_id = o.id))
  from private.stock_openings o left join public.staff s on s.id = o.confirmed_by where o.id = p_id $$;

create or replace function private.stock_opening_state() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_settings private.stock_settings;
begin
  if v_actor.role <> 'executive' then raise exception using errcode = '42501', message = 'executive_required'; end if;
  select * into v_settings from private.stock_settings;
  return jsonb_build_object(
    'settings', jsonb_build_object('cutover_date', v_settings.cutover_date, 'vat_rate_bp', v_settings.vat_rate_bp,
      'opening_confirmed_at', v_settings.opening_confirmed_at, 'cutover_locked_at', v_settings.cutover_locked_at, 'version', v_settings.version),
    'confirmed', private.stock_opening_json((select id from private.stock_openings where state = 'confirmed' and reversed_at is null)),
    'draft', private.stock_opening_json((select id from private.stock_openings where state = 'draft')),
    'last_reversed', private.stock_opening_json((select id from private.stock_openings where reversed_at is not null order by reversed_at desc, id limit 1)));
end $$;

create function public.stock_reverse_issue(p_slip_id uuid, p_reason text, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_reverse_issue(p_slip_id, p_reason, p_request_id) $$;
create function public.stock_reverse_bill(p_bill_id uuid, p_reason text, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_reverse_bill(p_bill_id, p_reason, p_request_id) $$;
create function public.stock_reverse_opening(p_opening_id uuid, p_reason text, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_reverse_opening(p_opening_id, p_reason, p_request_id) $$;

revoke all on function private.stock_refuse_dependent_issues(uuid[]) from public, anon, authenticated;
revoke all on function
  private.stock_reverse_issue(uuid, text, uuid), public.stock_reverse_issue(uuid, text, uuid),
  private.stock_reverse_bill(uuid, text, uuid), public.stock_reverse_bill(uuid, text, uuid),
  private.stock_reverse_opening(uuid, text, uuid), public.stock_reverse_opening(uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function
  private.stock_reverse_issue(uuid, text, uuid), public.stock_reverse_issue(uuid, text, uuid),
  private.stock_reverse_bill(uuid, text, uuid), public.stock_reverse_bill(uuid, text, uuid),
  private.stock_reverse_opening(uuid, text, uuid), public.stock_reverse_opening(uuid, text, uuid)
  to authenticated;

commit;

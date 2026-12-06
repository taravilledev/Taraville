-- BKP Stock MVP B5b (contract-stock-mvp-2026-11-29 §6.4, ADR 0070): purchase bill attachments.
-- Private bucket stock-evidence (same policies as sales-evidence), the file-link table, attach/detach RPCs, and `files` in stock_bill.
-- Not applied to any remote project.
begin;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('stock-evidence','stock-evidence',false,10485760,array['image/jpeg','image/png','image/webp','application/pdf']) on conflict(id) do nothing;
do $$ begin
  if exists(select 1 from storage.buckets where id = 'stock-evidence' and public) then
    raise exception 'stock_evidence_bucket_must_be_private';
  end if;
end $$;

-- Path <bill-uuid>/bill/<uuid>.<ext>. Read: stock.cost_view. Write: also stock.receive, and the bill is a draft or confirmed (not reversed).
create function private.stock_evidence_allowed(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_bill private.stock_bills;
begin
  if p_name is null or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/bill/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$' then return false; end if;
  select * into v_bill from private.stock_bills where id = split_part(p_name, '/', 1)::uuid;
  if v_bill.id is null or not private.sales_allowed('stock.cost_view') then return false; end if;
  if not p_write then return true; end if;
  return private.sales_allowed('stock.receive') and v_bill.reversed_at is null;
end $$;

create policy stock_evidence_read on storage.objects for select to authenticated
  using (bucket_id = 'stock-evidence' and private.stock_evidence_allowed(name, false));
create policy stock_evidence_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'stock-evidence' and private.stock_evidence_allowed(name, true));
-- Keep this bucket protected even if a later feature introduces a broad policy for another bucket.
create policy stock_evidence_read_boundary on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'stock-evidence' or private.stock_evidence_allowed(name, false));
create policy stock_evidence_insert_boundary on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'stock-evidence' or private.stock_evidence_allowed(name, true));
create policy stock_evidence_no_update on storage.objects as restrictive for update to authenticated
  using (bucket_id <> 'stock-evidence') with check (bucket_id <> 'stock-evidence');
create policy stock_evidence_no_delete on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'stock-evidence');
create policy stock_evidence_no_anon on storage.objects as restrictive for all to anon
  using (bucket_id <> 'stock-evidence') with check (bucket_id <> 'stock-evidence');

-- shortcut: objects of deleted drafts stay in stock-evidence, a service-role cleanup job when storage cost matters
create table private.stock_bill_files (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references private.stock_bills(id) on delete cascade,
  path text not null unique,
  mime text not null,
  size_bytes bigint not null,
  attached_by uuid not null references public.staff(id),
  attached_at timestamptz not null default now(),
  detached_at timestamptz,
  detached_by uuid references public.staff(id),
  detach_reason text check (length(detach_reason) between 1 and 500),
  check ((detached_at is null) = (detached_by is null))
);
create index stock_bill_files_bill_idx on private.stock_bill_files (bill_id);
alter table private.stock_bill_files enable row level security;
revoke all on private.stock_bill_files from public, anon, authenticated;

create function private.stock_attach_bill_file(p_bill_id uuid, p_path text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_bill private.stock_bills;
  v_payload jsonb := jsonb_build_object('bill_id', p_bill_id, 'path', p_path);
  v_result jsonb;
  v_meta jsonb;
  v_id uuid;
begin
  if not (private.sales_allowed('stock.receive') and private.sales_allowed('stock.cost_view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  select * into v_bill from private.stock_bills where id = p_bill_id for update;
  v_result := private.sales_replay('stock.bill.file.attach', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if v_bill.id is null then raise exception using errcode = '42501', message = 'bill_unavailable'; end if;
  if v_bill.reversed_at is not null then raise exception using errcode = '22023', message = 'bill_reversed'; end if;
  select metadata into v_meta from storage.objects where bucket_id = 'stock-evidence' and name = p_path;
  if not private.stock_evidence_allowed(p_path, false) or split_part(p_path, '/', 1) <> v_bill.id::text or v_meta is null
    or v_meta->>'mimetype' is null or v_meta->>'size' is null then
    raise exception using errcode = '22023', message = 'evidence_required';
  end if;
  if exists (select 1 from private.stock_bill_files where path = p_path) then
    raise exception using errcode = '22023', message = 'file_already_attached';
  end if;
  insert into private.stock_bill_files (bill_id, path, mime, size_bytes, attached_by)
  values (v_bill.id, p_path, v_meta->>'mimetype', (v_meta->>'size')::bigint, v_actor.id) returning id into v_id;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.bill.file.attach',
    jsonb_build_object('entity', 'bill', 'entity_id', v_bill.id, 'file_id', v_id, 'path', p_path));
  return private.sales_remember('stock.bill.file.attach', p_request_id, v_payload, jsonb_build_object('id', v_id));
end $$;

create function private.stock_detach_bill_file(p_file_id uuid, p_reason text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_bill private.stock_bills;
  v_file private.stock_bill_files;
  v_reason text := nullif(btrim(p_reason), '');
  v_payload jsonb := jsonb_build_object('file_id', p_file_id, 'reason', v_reason);
  v_result jsonb;
begin
  if not (private.sales_allowed('stock.receive') and private.sales_allowed('stock.cost_view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  -- Lock order: bill first (stock_delete_bill_draft locks the bill, then cascades to the file rows), then the file.
  select * into v_bill from private.stock_bills where id = (select bill_id from private.stock_bill_files where id = p_file_id) for update;
  v_result := private.sales_replay('stock.bill.file.detach', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  select * into v_file from private.stock_bill_files where id = p_file_id for update;
  if v_file.id is null or v_bill.id is null then raise exception using errcode = '42501', message = 'file_unavailable'; end if;
  if v_bill.reversed_at is not null then raise exception using errcode = '22023', message = 'bill_reversed'; end if;
  if v_bill.state = 'confirmed' then
    if v_actor.role <> 'executive' then raise exception using errcode = '42501', message = 'executive_required'; end if;
    if v_reason is null then raise exception using errcode = '22023', message = 'invalid_reason'; end if;
  end if;
  if length(v_reason) > 500 then raise exception using errcode = '22023', message = 'invalid_reason'; end if;
  if v_file.detached_at is not null then raise exception using errcode = '22023', message = 'file_already_detached'; end if;
  update private.stock_bill_files set detached_at = now(), detached_by = v_actor.id, detach_reason = v_reason where id = v_file.id;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.bill.file.detach',
    jsonb_build_object('entity', 'bill', 'entity_id', v_bill.id, 'file_id', v_file.id, 'path', v_file.path, 'reason', v_reason));
  return private.sales_remember('stock.bill.file.detach', p_request_id, v_payload, jsonb_build_object('id', v_file.id));
end $$;

-- B5a stock_bill (20261206110000) with `files`, `can_attach` and `can_detach` added; the rest is unchanged.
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
    'cutover_date', (select cutover_date from private.stock_settings));
  if v_cv then v_head := v_head || jsonb_build_object('invoice_vat_cents', v_bill.invoice_vat_cents::text); end if;
  return v_head || jsonb_build_object('lines', v_lines, 'totals', v_totals, 'effects', v_effects,
    'files', v_files, 'can_attach', v_can_attach, 'can_detach', v_can_detach);
end $$;

create function public.stock_attach_bill_file(p_bill_id uuid, p_path text, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_attach_bill_file(p_bill_id, p_path, p_request_id) $$;
create function public.stock_detach_bill_file(p_file_id uuid, p_reason text, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_detach_bill_file(p_file_id, p_reason, p_request_id) $$;

revoke all on function
  private.stock_evidence_allowed(text, boolean),
  private.stock_attach_bill_file(uuid, text, uuid), public.stock_attach_bill_file(uuid, text, uuid),
  private.stock_detach_bill_file(uuid, text, uuid), public.stock_detach_bill_file(uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function
  private.stock_evidence_allowed(text, boolean),
  private.stock_attach_bill_file(uuid, text, uuid), public.stock_attach_bill_file(uuid, text, uuid),
  private.stock_detach_bill_file(uuid, text, uuid), public.stock_detach_bill_file(uuid, text, uuid)
  to authenticated;

commit;

-- BKP Stock MVP B5a (contract-stock-mvp-2026-11-29 §5-§7, §9; ADR 0067, ADR 0068 Decisions 5-6 and 8, ADR 0069): purchase bills without attachments.
-- Tables are private like the catalog: no API role touches them, reads go through stock_bills / stock_bill. Also creates the shared slip and cost-row
-- tables (B6 adds issue slips, B7 the reversals) and closes the B4 shortcut in stock_save_product (unit and decimals locked once a Lot exists).
-- Not applied to any remote project.
begin;

create table private.stock_bills (
  id uuid primary key default gen_random_uuid(),
  number text unique,
  state text not null default 'draft' check (state in ('draft', 'confirmed')),
  version bigint not null default 1,
  created_by uuid not null references public.staff(id),
  created_at timestamptz not null default now(),
  confirmed_by uuid references public.staff(id),
  confirmed_at timestamptz,
  -- Header fields may be empty in a draft; confirmation requires all of them (check below).
  supplier_id uuid references private.stock_suppliers(id),
  supplier_bill_no text check (length(supplier_bill_no) between 1 and 100),
  supplier_bill_no_norm text check (length(supplier_bill_no_norm) between 1 and 100),
  bill_date date,
  vat_mode text check (vat_mode in ('none', 'included', 'added')),
  -- Null in a draft; copied from stock_settings at confirmation.
  vat_rate_bp integer check (vat_rate_bp between 0 and 10000),
  invoice_vat_cents bigint not null default 0 check (invoice_vat_cents >= 0),
  duplicate_acknowledged boolean not null default false,
  late_post_reason text check (length(late_post_reason) between 1 and 500),
  reversed_at timestamptz,
  reversed_by uuid references public.staff(id),
  reversal_reason text check (length(reversal_reason) between 1 and 500),
  check ((state = 'confirmed') = (number is not null and confirmed_at is not null and confirmed_by is not null)),
  check (state = 'draft' or (supplier_id is not null and supplier_bill_no is not null and supplier_bill_no_norm is not null
    and bill_date is not null and vat_mode is not null and vat_rate_bp is not null)),
  check ((supplier_bill_no is null) = (supplier_bill_no_norm is null)),
  check ((reversed_at is null) = (reversed_by is null) and (reversed_at is null) = (reversal_reason is null)),
  check (reversed_at is null or state = 'confirmed')
);
create index stock_bills_supplier_bill_idx on private.stock_bills (supplier_id, supplier_bill_no_norm) where state = 'confirmed';
create index stock_bills_bill_date_idx on private.stock_bills (bill_date);

create table private.stock_bill_lines (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references private.stock_bills(id) on delete cascade,
  line_no integer not null check (line_no > 0),
  kind text not null check (kind in ('material', 'expense', 'discount')),
  product_id uuid references private.stock_products(id),
  expense_category_id uuid references private.stock_expense_categories(id),
  quantity numeric(18,3) check (quantity > 0),
  -- Unit price as printed, in 1/100 satang (baht x 10^4): 41.3333 baht is 413333.
  unit_price_centi bigint check (unit_price_centi >= 0),
  discount_cents bigint check (discount_cents > 0),
  line_cents bigint not null default 0,
  pre_vat_cents bigint not null default 0,
  vat_cents bigint not null default 0,
  project_id uuid references public.projects(id),
  plot_id uuid references private.stock_project_plots(id),
  posting text check (posting in ('posted', 'excluded_pre_cutover')),
  exclusion_override_reason text check (length(exclusion_override_reason) between 1 and 500),
  unique (bill_id, line_no),
  check (
    (kind = 'material' and product_id is not null and expense_category_id is null and quantity is not null and unit_price_centi is not null and discount_cents is null)
    or (kind = 'expense' and product_id is null and expense_category_id is not null and quantity is not null and unit_price_centi is not null and discount_cents is null)
    or (kind = 'discount' and product_id is null and expense_category_id is null and quantity is null and unit_price_centi is null and discount_cents is not null)),
  check (plot_id is null or project_id is not null),
  check (exclusion_override_reason is null or posting = 'posted')
);
-- One discount line per destination (contract §6.2); null (warehouse) takes a fixed key.
create unique index stock_bill_lines_discount_dest_idx on private.stock_bill_lines
  (bill_id, coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid)) where kind = 'discount';

-- Lots from bills (B8 created opening Lots only).
alter table private.stock_lots drop constraint stock_lots_source_check;
alter table private.stock_lots
  add constraint stock_lots_source_check check (source in ('opening', 'bill')),
  add column bill_line_id uuid unique references private.stock_bill_lines(id),
  add constraint stock_lots_source_ref_check check ((source = 'opening') = (opening_line_id is not null) and (source = 'bill') = (bill_line_id is not null));

-- Shared with B6 (warehouse issue): B5 creates the auto slip of a bill only. One per Project per bill.
create table private.stock_slips (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  project_id uuid not null references public.projects(id),
  source text not null check (source in ('bill')),
  bill_id uuid references private.stock_bills(id),
  created_by uuid not null references public.staff(id),
  created_at timestamptz not null default now(),
  reversed_at timestamptz,
  reversed_by uuid references public.staff(id),
  reversal_reason text check (length(reversal_reason) between 1 and 500),
  unique (bill_id, project_id),
  check ((source = 'bill') = (bill_id is not null)),
  check ((reversed_at is null) = (reversed_by is null) and (reversed_at is null) = (reversal_reason is null))
);

create table private.stock_slip_lines (
  id uuid primary key default gen_random_uuid(),
  slip_id uuid not null references private.stock_slips(id),
  line_no integer not null check (line_no > 0),
  product_id uuid not null references private.stock_products(id),
  lot_id uuid not null references private.stock_lots(id),
  plot_id uuid references private.stock_project_plots(id),
  quantity numeric(18,3) not null check (quantity > 0),
  pre_vat_cents bigint not null check (pre_vat_cents >= 0),
  vat_cents bigint not null check (vat_cents >= 0),
  bill_line_id uuid references private.stock_bill_lines(id),
  unique (slip_id, line_no)
);

-- What B10 reads: Project cost is the sum of pre_vat_cents, VAT beside it. A null project_id is warehouse expense.
create table private.stock_cost_rows (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects(id),
  plot_id uuid references private.stock_project_plots(id),
  kind text not null check (kind in ('material_stock', 'expense')),
  pre_vat_cents bigint not null,
  vat_cents bigint not null,
  bill_id uuid references private.stock_bills(id),
  bill_line_id uuid references private.stock_bill_lines(id),
  slip_line_id uuid references private.stock_slip_lines(id),
  product_id uuid references private.stock_products(id),
  expense_category_id uuid references private.stock_expense_categories(id),
  created_at timestamptz not null default now(),
  check (kind <> 'material_stock' or (slip_line_id is not null and project_id is not null)),
  check (kind <> 'expense' or bill_line_id is not null)
);
create index stock_cost_rows_project_idx on private.stock_cost_rows (project_id);
create index stock_cost_rows_bill_idx on private.stock_cost_rows (bill_id);

alter table private.stock_bills enable row level security;
alter table private.stock_bill_lines enable row level security;
alter table private.stock_slips enable row level security;
alter table private.stock_slip_lines enable row level security;
alter table private.stock_cost_rows enable row level security;
revoke all on private.stock_bills, private.stock_bill_lines, private.stock_slips, private.stock_slip_lines, private.stock_cost_rows from public, anon, authenticated;

-- Amounts of one bill (contract §6.2). Recomputes every line from quantity and price, then puts the difference to the invoice VAT on one line.
-- Strict (confirmation) raises vat_mismatch; the draft save leaves the per-line amounts as computed so the screen can show the difference.
-- Every UPDATE has a WHERE: PostgREST sessions load safeupdate.
create function private.stock_bill_price(p_bill_id uuid, p_mode text, p_rate_bp integer, p_invoice_vat bigint, p_strict boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_mode text := coalesce(p_mode, 'none');
  v_rate integer := coalesce(p_rate_bp, 0);
  v_invoice bigint := coalesce(p_invoice_vat, 0);
  v_sum bigint;
  v_diff bigint;
  v_target private.stock_bill_lines;
  v_bad boolean;
begin
  update private.stock_bill_lines set
    line_cents = case when kind = 'discount' then -discount_cents else round(quantity * unit_price_centi / 100)::bigint end
  where bill_id = p_bill_id;
  update private.stock_bill_lines set
    vat_cents = case v_mode
      when 'added' then round(line_cents::numeric * v_rate / 10000)::bigint
      when 'included' then round(line_cents::numeric * v_rate / (10000 + v_rate))::bigint
      else 0 end
  where bill_id = p_bill_id;
  update private.stock_bill_lines set pre_vat_cents = case when v_mode = 'included' then line_cents - vat_cents else line_cents end
  where bill_id = p_bill_id;

  select coalesce(sum(vat_cents), 0) into v_sum from private.stock_bill_lines where bill_id = p_bill_id;
  v_diff := v_invoice - v_sum;
  select * into v_target from private.stock_bill_lines where bill_id = p_bill_id and kind <> 'discount' order by line_cents desc, line_no limit 1;
  if v_mode = 'none' then
    v_bad := v_invoice <> 0;
  else
    v_bad := v_diff <> 0 and (v_target.id is null or abs(v_diff) > 100 or v_target.vat_cents + v_diff < 0
      or (v_mode = 'included' and v_target.pre_vat_cents - v_diff < 0));
  end if;
  if v_bad then
    if p_strict then raise exception using errcode = '22023', message = 'vat_mismatch'; end if;
    return;
  end if;
  if v_diff <> 0 then
    update private.stock_bill_lines set vat_cents = vat_cents + v_diff,
      pre_vat_cents = pre_vat_cents - case when v_mode = 'included' then v_diff else 0 end
    where id = v_target.id;
  end if;
end $$;

-- p_header: {supplier_id, supplier_bill_no, bill_date, vat_mode, invoice_vat_cents}; p_lines:
-- [{kind, product_id?, expense_category_id?, quantity?, unit_price_centi?, discount_cents?, project_id?, plot_id?}]. Amounts are digit strings.
-- Lock order (contract §1a): the Projects named by the new lines, then the draft.
create function private.stock_save_bill_draft(p_id uuid, p_version bigint, p_header jsonb, p_lines jsonb, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_bill private.stock_bills;
  v_payload jsonb := jsonb_build_object('id', p_id, 'version', p_version, 'header', p_header, 'lines', p_lines);
  v_result jsonb;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_pids uuid[];
  v_text text;
  v_supplier_id uuid;
  v_bill_no text;
  v_norm text;
  v_date date;
  v_mode text;
  v_invoice bigint;
  v_line jsonb;
  v_no integer := 0;
  v_kind text;
  v_product private.stock_products;
  v_category private.stock_expense_categories;
  v_project public.projects;
  v_product_id uuid;
  v_category_id uuid;
  v_project_id uuid;
  v_plot_id uuid;
  v_qty text;
  v_price text;
  v_disc text;
  v_amount numeric;
  v_dest text[] := '{}';
  v_rate integer;
begin
  if not (private.sales_allowed('stock.receive') and private.sales_allowed('stock.cost_view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  if p_header is null or jsonb_typeof(p_header) <> 'object' then raise exception using errcode = '22023', message = 'invalid_bill'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 300 then
    raise exception using errcode = '22023', message = 'invalid_bill_lines';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) e where jsonb_typeof(e) = 'object' and nullif(btrim(e->>'project_id'), '') is not null)
    and not private.sales_allowed('stock.issue') then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;

  select coalesce(array_agg(distinct (e->>'project_id')::uuid order by (e->>'project_id')::uuid), '{}') into v_pids
  from jsonb_array_elements(p_lines) e where jsonb_typeof(e) = 'object' and (e->>'project_id') ~* v_uuid;
  perform 1 from public.projects where id = any (v_pids) order by id for share;
  if p_id is not null then
    select * into v_bill from private.stock_bills where id = p_id for update;
    if v_bill.id is null then raise exception using errcode = '42501', message = 'bill_unavailable'; end if;
  end if;
  v_result := private.sales_replay('stock.bill.save', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if p_id is not null then
    if v_bill.state <> 'draft' then raise exception using errcode = '22023', message = 'bill_not_draft'; end if;
    if p_version is distinct from v_bill.version then raise exception using errcode = 'PT409', message = 'stale_bill'; end if;
  end if;

  -- Header: every field may be empty in a draft, but what is given must be valid.
  v_text := nullif(btrim(p_header->>'supplier_id'), '');
  if v_text is not null then
    if v_text !~* v_uuid or not exists (select 1 from private.stock_suppliers where id = v_text::uuid and is_active) then
      raise exception using errcode = '22023', message = 'invalid_bill_supplier';
    end if;
    v_supplier_id := v_text::uuid;
  end if;
  v_bill_no := nullif(btrim(p_header->>'supplier_bill_no'), '');
  if v_bill_no is not null then
    v_norm := regexp_replace(upper(v_bill_no), '[[:space:]/-]', '', 'g');
    if length(v_bill_no) > 100 or v_norm = '' then raise exception using errcode = '22023', message = 'invalid_supplier_bill_no'; end if;
  end if;
  v_text := nullif(btrim(p_header->>'bill_date'), '');
  if v_text is not null then
    if v_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception using errcode = '22023', message = 'invalid_bill_date'; end if;
    begin
      v_date := v_text::date;
    exception when others then
      raise exception using errcode = '22023', message = 'invalid_bill_date';
    end;
    if v_date > (now() at time zone 'Asia/Bangkok')::date then raise exception using errcode = '22023', message = 'invalid_bill_date'; end if;
  end if;
  v_mode := nullif(btrim(p_header->>'vat_mode'), '');
  if v_mode is not null and v_mode not in ('none', 'included', 'added') then raise exception using errcode = '22023', message = 'invalid_vat_mode'; end if;
  v_text := nullif(btrim(p_header->>'invoice_vat_cents'), '');
  if length(coalesce(v_text, '')) > 12 then raise exception using errcode = '22023', message = 'invalid_money'; end if;
  v_invoice := coalesce(private.sales_money(v_text), 0);

  if p_id is null then
    insert into private.stock_bills (created_by, supplier_id, supplier_bill_no, supplier_bill_no_norm, bill_date, vat_mode, invoice_vat_cents)
    values (v_actor.id, v_supplier_id, v_bill_no, v_norm, v_date, v_mode, v_invoice) returning * into v_bill;
  else
    delete from private.stock_bill_lines where bill_id = v_bill.id;
    update private.stock_bills set supplier_id = v_supplier_id, supplier_bill_no = v_bill_no, supplier_bill_no_norm = v_norm, bill_date = v_date,
      vat_mode = v_mode, invoice_vat_cents = v_invoice, version = version + 1
    where id = v_bill.id returning * into v_bill;
  end if;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_no := v_no + 1;
    if jsonb_typeof(v_line) <> 'object' then raise exception using errcode = '22023', message = 'invalid_bill_lines'; end if;
    v_kind := v_line->>'kind';
    if v_kind is null or v_kind not in ('material', 'expense', 'discount') then raise exception using errcode = '22023', message = 'invalid_bill_lines'; end if;
    v_product_id := null; v_category_id := null; v_qty := null; v_price := null; v_disc := null; v_project_id := null; v_plot_id := null;

    if v_kind = 'material' then
      if coalesce(v_line->>'product_id', '') !~* v_uuid then raise exception using errcode = '22023', message = 'invalid_bill_product'; end if;
      select * into v_product from private.stock_products where id = (v_line->>'product_id')::uuid;
      if v_product.id is null or not v_product.is_active then raise exception using errcode = '22023', message = 'invalid_bill_product'; end if;
      v_product_id := v_product.id;
      v_qty := v_line->>'quantity';
      if v_qty is null or v_qty !~ '^[0-9]{1,12}(\.[0-9]{1,3})?$' or v_qty::numeric <= 0
        or length(coalesce(substring(v_qty from '\.([0-9]+)$'), '')) > v_product.qty_decimals then
        raise exception using errcode = '22023', message = 'invalid_quantity';
      end if;
    elsif v_kind = 'expense' then
      if coalesce(v_line->>'expense_category_id', '') !~* v_uuid then raise exception using errcode = '22023', message = 'invalid_expense_category'; end if;
      select * into v_category from private.stock_expense_categories where id = (v_line->>'expense_category_id')::uuid;
      if v_category.id is null or not v_category.is_active then raise exception using errcode = '22023', message = 'invalid_expense_category'; end if;
      v_category_id := v_category.id;
      v_qty := v_line->>'quantity';
      if v_qty is null or v_qty !~ '^[0-9]{1,12}(\.[0-9]{1,3})?$' or v_qty::numeric <= 0 then raise exception using errcode = '22023', message = 'invalid_quantity'; end if;
    else
      v_disc := v_line->>'discount_cents';
      if v_disc is null or v_disc !~ '^[0-9]{1,12}$' or v_disc::bigint <= 0 then raise exception using errcode = '22023', message = 'invalid_money'; end if;
    end if;
    if v_kind <> 'discount' then
      v_price := v_line->>'unit_price_centi';
      if v_price is null or v_price !~ '^[0-9]{1,12}$' then raise exception using errcode = '22023', message = 'invalid_money'; end if;
      v_amount := round(v_qty::numeric * v_price::bigint / 100);
      if v_amount > 9999999999999 then raise exception using errcode = '22023', message = 'invalid_money'; end if;
    end if;

    v_text := nullif(btrim(v_line->>'project_id'), '');
    if v_text is not null then
      if v_text !~* v_uuid then raise exception using errcode = '42501', message = 'project_unavailable'; end if;
      select * into v_project from public.projects where id = v_text::uuid;
      if v_project.id is null or v_project.brand <> 'BAAN_KUNAPAP' then raise exception using errcode = '42501', message = 'project_unavailable'; end if;
      -- A cancelled Project may sit in a draft only for the Executive (late post, ADR 0067 Decision 11); confirmation decides.
      if v_project.status <> 'active' and v_actor.role <> 'executive' then raise exception using errcode = '22023', message = 'project_cancelled'; end if;
      v_project_id := v_project.id;
    end if;
    v_text := nullif(btrim(v_line->>'plot_id'), '');
    if v_text is not null then
      if v_project_id is null or v_text !~* v_uuid
        or not exists (select 1 from private.stock_project_plots where id = v_text::uuid and project_id = v_project_id and is_active) then
        raise exception using errcode = '22023', message = 'invalid_plot';
      end if;
      v_plot_id := v_text::uuid;
    end if;
    if v_kind = 'discount' then
      if coalesce(v_project_id::text, 'warehouse') = any (v_dest) then raise exception using errcode = '22023', message = 'duplicate_discount'; end if;
      v_dest := v_dest || coalesce(v_project_id::text, 'warehouse');
    end if;

    insert into private.stock_bill_lines (bill_id, line_no, kind, product_id, expense_category_id, quantity, unit_price_centi, discount_cents, project_id, plot_id)
    values (v_bill.id, v_no, v_kind, v_product_id, v_category_id, v_qty::numeric, v_price::bigint, v_disc::bigint, v_project_id, v_plot_id);
  end loop;

  select vat_rate_bp into v_rate from private.stock_settings;
  perform private.stock_bill_price(v_bill.id, v_bill.vat_mode, v_rate, v_bill.invoice_vat_cents, false);

  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.bill.save',
    jsonb_build_object('entity', 'bill', 'entity_id', v_bill.id, 'line_count', v_no));
  return private.sales_remember('stock.bill.save', p_request_id, v_payload, jsonb_build_object('id', v_bill.id, 'version', v_bill.version));
end $$;

create function private.stock_delete_bill_draft(p_id uuid, p_version bigint, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_bill private.stock_bills;
  v_payload jsonb := jsonb_build_object('id', p_id, 'version', p_version);
  v_result jsonb;
begin
  if not private.sales_allowed('stock.receive') then raise exception using errcode = '42501', message = 'sales_permission_denied'; end if;
  select * into v_bill from private.stock_bills where id = p_id for update;
  v_result := private.sales_replay('stock.bill.delete', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if v_bill.id is null then raise exception using errcode = '42501', message = 'bill_unavailable'; end if;
  if v_bill.state <> 'draft' then raise exception using errcode = '22023', message = 'bill_not_draft'; end if;
  if p_version is distinct from v_bill.version then raise exception using errcode = 'PT409', message = 'stale_bill'; end if;
  delete from private.stock_bill_lines where bill_id = v_bill.id;
  delete from private.stock_bills where id = v_bill.id;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.bill.delete',
    jsonb_build_object('entity', 'bill', 'entity_id', v_bill.id, 'supplier_bill_no', v_bill.supplier_bill_no));
  return private.sales_remember('stock.bill.delete', p_request_id, v_payload, jsonb_build_object('id', v_bill.id));
end $$;

-- Contract §6.3. Lock order (§1a): read the Project ids unlocked, lock those Projects for share, lock the bill, re-check the version and the
-- Project id set, then read the settings for share.
create function private.stock_confirm_bill(p_id uuid, p_version bigint, p_acknowledge_duplicate boolean, p_late_reason text, p_overrides jsonb, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_bill private.stock_bills;
  v_settings private.stock_settings;
  v_payload jsonb := jsonb_build_object('id', p_id, 'version', p_version, 'acknowledge', p_acknowledge_duplicate,
    'late_reason', p_late_reason, 'overrides', p_overrides);
  v_result jsonb;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_pids uuid[];
  v_pids_now uuid[];
  v_project public.projects;
  v_line private.stock_bill_lines;
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_reason text := btrim(p_late_reason);
  v_late boolean := false;
  v_dup boolean := false;
  v_override jsonb;
  v_over_reason text;
  v_candidate boolean;
  v_excluded boolean;
  v_number text;
  v_lot_id uuid;
  v_slip_id uuid;
  v_slip_line_id uuid;
  v_lots integer := 0;
  v_slips integer := 0;
  v_pre numeric;
  v_vat numeric;
begin
  if not (private.sales_allowed('stock.receive') and private.sales_allowed('stock.cost_view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  select * into v_bill from private.stock_bills where id = p_id;
  select coalesce(array_agg(distinct project_id order by project_id), '{}') into v_pids
  from private.stock_bill_lines where bill_id = p_id and project_id is not null;
  if cardinality(v_pids) > 0 and not private.sales_allowed('stock.issue') then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  perform 1 from public.projects where id = any (v_pids) order by id for share;
  select * into v_bill from private.stock_bills where id = p_id for update;
  v_result := private.sales_replay('stock.bill.confirm', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if v_bill.id is null then raise exception using errcode = '42501', message = 'bill_unavailable'; end if;
  if v_bill.state <> 'draft' then raise exception using errcode = '22023', message = 'bill_not_draft'; end if;
  if p_version is distinct from v_bill.version then raise exception using errcode = 'PT409', message = 'stale_bill'; end if;
  select coalesce(array_agg(distinct project_id order by project_id), '{}') into v_pids_now
  from private.stock_bill_lines where bill_id = p_id and project_id is not null;
  if v_pids_now is distinct from v_pids then raise exception using errcode = 'PT409', message = 'stale_bill'; end if;
  select * into v_settings from private.stock_settings for share;

  if v_settings.opening_confirmed_at is null then raise exception using errcode = '22023', message = 'opening_required'; end if;
  if v_bill.supplier_id is null or v_bill.supplier_bill_no is null or v_bill.bill_date is null or v_bill.vat_mode is null then
    raise exception using errcode = '22023', message = 'invalid_bill';
  end if;
  if not exists (select 1 from private.stock_suppliers where id = v_bill.supplier_id and is_active) then
    raise exception using errcode = '22023', message = 'invalid_bill_supplier';
  end if;
  if not exists (select 1 from private.stock_bill_lines where bill_id = v_bill.id) then raise exception using errcode = '22023', message = 'empty_bill'; end if;
  if v_bill.bill_date > v_today then raise exception using errcode = '22023', message = 'invalid_bill_date'; end if;
  if exists (select 1 from private.stock_bill_lines l left join private.stock_products p on p.id = l.product_id
    where l.bill_id = v_bill.id and l.kind = 'material' and not p.is_active) then
    raise exception using errcode = '22023', message = 'invalid_bill_product';
  end if;
  if exists (select 1 from private.stock_bill_lines l left join private.stock_expense_categories c on c.id = l.expense_category_id
    where l.bill_id = v_bill.id and l.kind = 'expense' and not c.is_active) then
    raise exception using errcode = '22023', message = 'invalid_expense_category';
  end if;

  -- Projects: active, or the Executive's late post to a Project cancelled since the purchase (ADR 0067 Decision 11).
  for v_project in select * from public.projects where id = any (v_pids) order by id loop
    if v_project.brand <> 'BAAN_KUNAPAP' then raise exception using errcode = '42501', message = 'project_unavailable'; end if;
    if v_project.status <> 'active' then
      if v_actor.role = 'executive' and v_bill.bill_date <= (v_project.cancelled_at at time zone 'Asia/Bangkok')::date
        and length(v_reason) between 1 and 500 then
        v_late := true;
      else
        raise exception using errcode = '22023', message = 'project_cancelled';
      end if;
    end if;
  end loop;
  if exists (select 1 from private.stock_bill_lines l where l.bill_id = v_bill.id and l.plot_id is not null
    and not exists (select 1 from private.stock_project_plots pl where pl.id = l.plot_id and pl.project_id = l.project_id)) then
    raise exception using errcode = '22023', message = 'invalid_plot';
  end if;

  -- Same supplier and normalised number: one confirmation at a time (ADR 0067).
  perform pg_advisory_xact_lock(hashtextextended('stock.bill.dup:' || v_bill.supplier_id::text || ':' || v_bill.supplier_bill_no_norm, 0));
  select exists (select 1 from private.stock_bills b where b.state = 'confirmed' and b.reversed_at is null and b.id <> v_bill.id
    and b.supplier_id = v_bill.supplier_id and b.supplier_bill_no_norm = v_bill.supplier_bill_no_norm) into v_dup;
  if v_dup and not coalesce(p_acknowledge_duplicate, false) then raise exception using errcode = '22023', message = 'duplicate_supplier_bill'; end if;

  -- Cut-over (contract §9): a bill dated before it excludes the warehouse material and warehouse discount lines. Only the Executive overrides.
  if p_overrides is not null and jsonb_typeof(p_overrides) <> 'array' then raise exception using errcode = '22023', message = 'invalid_override'; end if;
  if coalesce(jsonb_array_length(p_overrides), 0) > 0 then
    if v_actor.role <> 'executive' then raise exception using errcode = '42501', message = 'executive_required'; end if;
    for v_override in select value from jsonb_array_elements(p_overrides) loop
      if jsonb_typeof(v_override) <> 'object' or coalesce(v_override->>'line_id', '') !~* v_uuid
        or not exists (select 1 from private.stock_bill_lines l where l.id = (v_override->>'line_id')::uuid and l.bill_id = v_bill.id
          and v_bill.bill_date < v_settings.cutover_date and l.kind in ('material', 'discount') and l.project_id is null) then
        raise exception using errcode = '22023', message = 'invalid_override';
      end if;
      v_over_reason := btrim(v_override->>'reason');
      if v_over_reason is null or length(v_over_reason) not between 1 and 500 then raise exception using errcode = '22023', message = 'invalid_reason'; end if;
    end loop;
  end if;

  perform private.stock_bill_price(v_bill.id, v_bill.vat_mode, v_settings.vat_rate_bp, v_bill.invoice_vat_cents, true);
  v_number := private.sales_number('BAAN_KUNAPAP', 'PB');

  for v_line in select * from private.stock_bill_lines where bill_id = v_bill.id order by line_no loop
    v_candidate := v_bill.bill_date < v_settings.cutover_date and v_line.kind in ('material', 'discount') and v_line.project_id is null;
    v_over_reason := null;
    if v_candidate then
      select btrim(o->>'reason') into v_over_reason from jsonb_array_elements(coalesce(p_overrides, '[]'::jsonb)) o where o->>'line_id' = v_line.id::text limit 1;
    end if;
    v_excluded := v_candidate and v_over_reason is null;
    update private.stock_bill_lines set posting = case when v_excluded then 'excluded_pre_cutover' else 'posted' end,
      exclusion_override_reason = v_over_reason
    where id = v_line.id;
    if v_excluded then continue; end if;

    if v_line.kind = 'material' then
      insert into private.stock_lots (product_id, source, bill_line_id, quantity, pre_vat_cents, vat_cents, open_qty, open_pre_vat_cents, open_vat_cents, fifo_at)
      values (v_line.product_id, 'bill', v_line.id, v_line.quantity, v_line.pre_vat_cents, v_line.vat_cents, v_line.quantity, v_line.pre_vat_cents, v_line.vat_cents, now())
      returning id into v_lot_id;
      v_lots := v_lots + 1;
      if v_line.project_id is not null then
        select id into v_slip_id from private.stock_slips where bill_id = v_bill.id and project_id = v_line.project_id;
        if v_slip_id is null then
          insert into private.stock_slips (number, project_id, source, bill_id, created_by)
          values (private.sales_number('BAAN_KUNAPAP', 'RQ'), v_line.project_id, 'bill', v_bill.id, v_actor.id) returning id into v_slip_id;
          v_slips := v_slips + 1;
        end if;
        insert into private.stock_slip_lines (slip_id, line_no, product_id, lot_id, plot_id, quantity, pre_vat_cents, vat_cents, bill_line_id)
        values (v_slip_id, (select coalesce(max(line_no), 0) + 1 from private.stock_slip_lines where slip_id = v_slip_id), v_line.product_id, v_lot_id,
          v_line.plot_id, v_line.quantity, v_line.pre_vat_cents, v_line.vat_cents, v_line.id) returning id into v_slip_line_id;
        update private.stock_lots set open_qty = 0, open_pre_vat_cents = 0, open_vat_cents = 0 where id = v_lot_id;
        insert into private.stock_cost_rows (project_id, plot_id, kind, pre_vat_cents, vat_cents, bill_id, bill_line_id, slip_line_id, product_id)
        values (v_line.project_id, v_line.plot_id, 'material_stock', v_line.pre_vat_cents, v_line.vat_cents, v_bill.id, v_line.id, v_slip_line_id, v_line.product_id);
      end if;
    else
      insert into private.stock_cost_rows (project_id, plot_id, kind, pre_vat_cents, vat_cents, bill_id, bill_line_id, expense_category_id)
      values (v_line.project_id, v_line.plot_id, 'expense', v_line.pre_vat_cents, v_line.vat_cents, v_bill.id, v_line.id, v_line.expense_category_id);
    end if;
  end loop;

  update private.stock_bills set state = 'confirmed', number = v_number, confirmed_by = v_actor.id, confirmed_at = now(),
    vat_rate_bp = v_settings.vat_rate_bp, duplicate_acknowledged = v_dup,
    late_post_reason = case when v_late then v_reason else null end, version = version + 1
  where id = v_bill.id returning * into v_bill;

  select coalesce(sum(pre_vat_cents), 0), coalesce(sum(vat_cents), 0) into v_pre, v_vat from private.stock_bill_lines where bill_id = v_bill.id;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.bill.confirm',
    jsonb_build_object('entity', 'bill', 'entity_id', v_bill.id, 'number', v_number, 'supplier_id', v_bill.supplier_id,
      'supplier_bill_no', v_bill.supplier_bill_no, 'pre_vat_total', v_pre::text, 'vat_total', v_vat::text, 'lots', v_lots, 'slips', v_slips,
      'duplicate_acknowledged', v_dup, 'late_post_reason', v_bill.late_post_reason));
  return private.sales_remember('stock.bill.confirm', p_request_id, v_payload, jsonb_build_object('id', v_bill.id, 'number', v_number));
end $$;

create function private.stock_check_duplicate(p_supplier_id uuid, p_supplier_bill_no text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_norm text := regexp_replace(upper(btrim(coalesce(p_supplier_bill_no, ''))), '[[:space:]/-]', '', 'g');
  v_cv boolean;
begin
  if not private.sales_allowed('stock.receive') then raise exception using errcode = '42501', message = 'sales_permission_denied'; end if;
  v_cv := private.sales_allowed('stock.cost_view');
  if p_supplier_id is null or v_norm = '' then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'number', b.number, 'bill_date', b.bill_date,
      'total_cents', case when v_cv then ((select coalesce(sum(l.pre_vat_cents), 0) from private.stock_bill_lines l where l.bill_id = b.id) + b.invoice_vat_cents)::text end)
      order by b.confirmed_at, b.id)
    from private.stock_bills b where b.state = 'confirmed' and b.reversed_at is null and b.supplier_id = p_supplier_id and b.supplier_bill_no_norm = v_norm), '[]'::jsonb);
end $$;

-- ADR 0069: the VAT mode of the supplier's latest confirmed, non-reversed bill. Null when there is none.
create function private.stock_supplier_vat_default(p_supplier_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_bill private.stock_bills;
begin
  if not private.sales_allowed('stock.receive') then raise exception using errcode = '42501', message = 'sales_permission_denied'; end if;
  select * into v_bill from private.stock_bills where state = 'confirmed' and reversed_at is null and supplier_id = p_supplier_id
    order by confirmed_at desc, id desc limit 1;
  if v_bill.id is null then return null; end if;
  return jsonb_build_object('vat_mode', v_bill.vat_mode, 'number', v_bill.number, 'bill_date', v_bill.bill_date);
end $$;

-- shortcut: no paging, capped at 500 bills (newest first); page it when the list lags. Status and VAT filters are done in the screen.
create function private.stock_bills(p_month date, p_search text, p_supplier_id uuid)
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
        'vat_mode', x.vat_mode, 'duplicate_acknowledged', x.duplicate_acknowledged, 'created_by_name', x.created_by_name)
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

-- One bill for the editor and the read-only result. Unit prices and every amount only with stock.cost_view.
create function private.stock_bill(p_id uuid)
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
  return v_head || jsonb_build_object('lines', v_lines, 'totals', v_totals, 'effects', v_effects);
end $$;

-- B4 shortcut closed (contract §4): a Product's unit and decimals freeze once it has a Lot. Same signature as 20261129130000; the rest is unchanged.
create or replace function private.stock_save_product(p_id uuid, p_name text, p_unit_id uuid, p_qty_decimals integer, p_is_active boolean, p_version bigint, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_product private.stock_products;
  v_unit private.stock_units;
  v_name text := nullif(btrim(p_name), '');
  v_payload jsonb := jsonb_build_object('id', p_id, 'name', p_name, 'unit', p_unit_id, 'qty_decimals', p_qty_decimals, 'is_active', p_is_active, 'version', p_version);
  v_result jsonb;
begin
  if p_id is not null then
    select * into v_product from private.stock_products where id = p_id for update;
  end if;
  if not (private.sales_allowed('stock.product.maintain') and private.sales_allowed('stock.view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  if p_id is not null and v_product.id is null then raise exception using errcode = '42501', message = 'catalog_item_unavailable'; end if;
  v_result := private.sales_replay('stock.product.save', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if p_id is not null and p_version is distinct from v_product.version then raise exception using errcode = 'PT409', message = 'stale_product'; end if;
  if v_name is null or length(v_name) > 200 or p_is_active is null then raise exception using errcode = '22023', message = 'invalid_product'; end if;
  if p_qty_decimals is null or p_qty_decimals not between 0 and 3 then raise exception using errcode = '22023', message = 'invalid_qty_decimals'; end if;
  select * into v_unit from private.stock_units where id = p_unit_id;
  -- A Product may keep a deactivated unit it already has; a new Product or a changed unit needs an active one.
  if v_unit.id is null or (not v_unit.is_active and (p_id is null or p_unit_id is distinct from v_product.unit_id)) then
    raise exception using errcode = '22023', message = 'invalid_product_unit';
  end if;
  if p_id is not null and exists (select 1 from private.stock_lots where product_id = p_id) then
    if p_unit_id is distinct from v_product.unit_id then raise exception using errcode = '22023', message = 'product_unit_locked'; end if;
    if p_qty_decimals < (select max(scale(trim_scale(quantity))) from private.stock_lots where product_id = p_id) then
      raise exception using errcode = '22023', message = 'qty_decimals_locked';
    end if;
  end if;
  if p_id is null then
    insert into private.stock_products (name, unit_id, qty_decimals, is_active, created_by)
    values (v_name, p_unit_id, p_qty_decimals, p_is_active, v_actor.id) returning * into v_product;
  else
    update private.stock_products set name = v_name, unit_id = p_unit_id, qty_decimals = p_qty_decimals, is_active = p_is_active, version = version + 1
    where id = p_id returning * into v_product;
  end if;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.product.save',
    jsonb_build_object('entity', 'product', 'entity_id', v_product.id, 'name', v_name, 'unit_id', p_unit_id,
      'qty_decimals', p_qty_decimals, 'is_active', p_is_active));
  return private.sales_remember('stock.product.save', p_request_id, v_payload,
    jsonb_build_object('id', v_product.id, 'version', v_product.version));
end $$;

create function public.stock_save_bill_draft(p_id uuid, p_version bigint, p_header jsonb, p_lines jsonb, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_save_bill_draft(p_id, p_version, p_header, p_lines, p_request_id) $$;
create function public.stock_delete_bill_draft(p_id uuid, p_version bigint, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_delete_bill_draft(p_id, p_version, p_request_id) $$;
create function public.stock_confirm_bill(p_id uuid, p_version bigint, p_acknowledge_duplicate boolean, p_late_reason text, p_overrides jsonb, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_confirm_bill(p_id, p_version, p_acknowledge_duplicate, p_late_reason, p_overrides, p_request_id) $$;
create function public.stock_check_duplicate(p_supplier_id uuid, p_supplier_bill_no text)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_check_duplicate(p_supplier_id, p_supplier_bill_no) $$;
create function public.stock_supplier_vat_default(p_supplier_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_supplier_vat_default(p_supplier_id) $$;
create function public.stock_bills(p_month date, p_search text, p_supplier_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_bills(p_month, p_search, p_supplier_id) $$;
create function public.stock_bill(p_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_bill(p_id) $$;

revoke all on function
  private.stock_bill_price(uuid, text, integer, bigint, boolean),
  private.stock_save_bill_draft(uuid, bigint, jsonb, jsonb, uuid), public.stock_save_bill_draft(uuid, bigint, jsonb, jsonb, uuid),
  private.stock_delete_bill_draft(uuid, bigint, uuid), public.stock_delete_bill_draft(uuid, bigint, uuid),
  private.stock_confirm_bill(uuid, bigint, boolean, text, jsonb, uuid), public.stock_confirm_bill(uuid, bigint, boolean, text, jsonb, uuid),
  private.stock_check_duplicate(uuid, text), public.stock_check_duplicate(uuid, text),
  private.stock_supplier_vat_default(uuid), public.stock_supplier_vat_default(uuid),
  private.stock_bills(date, text, uuid), public.stock_bills(date, text, uuid),
  private.stock_bill(uuid), public.stock_bill(uuid)
  from public, anon, authenticated;
grant execute on function
  private.stock_save_bill_draft(uuid, bigint, jsonb, jsonb, uuid), public.stock_save_bill_draft(uuid, bigint, jsonb, jsonb, uuid),
  private.stock_delete_bill_draft(uuid, bigint, uuid), public.stock_delete_bill_draft(uuid, bigint, uuid),
  private.stock_confirm_bill(uuid, bigint, boolean, text, jsonb, uuid), public.stock_confirm_bill(uuid, bigint, boolean, text, jsonb, uuid),
  private.stock_check_duplicate(uuid, text), public.stock_check_duplicate(uuid, text),
  private.stock_supplier_vat_default(uuid), public.stock_supplier_vat_default(uuid),
  private.stock_bills(date, text, uuid), public.stock_bills(date, text, uuid),
  private.stock_bill(uuid), public.stock_bill(uuid)
  to authenticated;

commit;

-- BKP Stock MVP B4 (contract-stock-mvp-2026-11-29 §4): master data tables and their save RPCs.
-- One catalog for every BKP line (ADR 0068), so no business column. Tables are private like stock_project_plots: no API role touches them, reads go through stock_catalog.
-- Not applied to any remote project.
begin;

create table private.stock_units (
  id uuid primary key default gen_random_uuid(),
  label text not null check (length(btrim(label)) between 1 and 50),
  is_active boolean not null default true,
  created_by uuid references public.staff(id),
  created_at timestamptz not null default now()
);

create table private.stock_expense_categories (
  id uuid primary key default gen_random_uuid(),
  label text not null check (length(btrim(label)) between 1 and 100),
  is_active boolean not null default true,
  created_by uuid references public.staff(id),
  created_at timestamptz not null default now()
);
-- A label names one unit or category (decided 2026-11-29), like plot names: case- and space-insensitive.
create unique index stock_units_label_idx on private.stock_units (lower(btrim(label)));
create unique index stock_expense_categories_label_idx on private.stock_expense_categories (lower(btrim(label)));
-- No actor: seeded by the migration, not by a person.
insert into private.stock_expense_categories (label) values ('ค่าขนส่ง');

create table private.stock_products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 200),
  unit_id uuid not null references private.stock_units(id),
  qty_decimals smallint not null default 0 check (qty_decimals between 0 and 3),
  is_active boolean not null default true,
  version bigint not null default 1,
  legacy_id text,
  created_by uuid not null references public.staff(id),
  created_at timestamptz not null default now()
);
-- The one-off import is idempotent through this key.
create unique index stock_products_legacy_id_idx on private.stock_products (legacy_id) where legacy_id is not null;

create table private.stock_suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 200),
  tax_id text check (length(tax_id) <= 30),
  contact text check (length(contact) <= 200),
  phone text check (length(phone) <= 50),
  address text check (length(address) <= 500),
  is_active boolean not null default true,
  version bigint not null default 1,
  legacy_id text,
  created_by uuid not null references public.staff(id),
  created_at timestamptz not null default now()
);
create unique index stock_suppliers_legacy_id_idx on private.stock_suppliers (legacy_id) where legacy_id is not null;

alter table private.stock_units enable row level security;
alter table private.stock_expense_categories enable row level security;
alter table private.stock_products enable row level security;
alter table private.stock_suppliers enable row level security;
revoke all on private.stock_units, private.stock_expense_categories, private.stock_products, private.stock_suppliers from public, anon, authenticated;

-- Units and expense categories: Executive only, a role check and never a capability (contract §2.4).
create function private.stock_save_unit(p_id uuid, p_label text, p_is_active boolean, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_unit private.stock_units;
  v_label text := nullif(btrim(p_label), '');
  v_payload jsonb := jsonb_build_object('id', p_id, 'label', p_label, 'is_active', p_is_active);
  v_result jsonb;
begin
  if p_id is not null then
    select * into v_unit from private.stock_units where id = p_id for update;
  end if;
  if v_actor.role <> 'executive' then raise exception using errcode = '42501', message = 'executive_required'; end if;
  if p_id is not null and v_unit.id is null then raise exception using errcode = '42501', message = 'catalog_item_unavailable'; end if;
  v_result := private.sales_replay('stock.unit.save', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if v_label is null or length(v_label) > 50 or p_is_active is null then raise exception using errcode = '22023', message = 'invalid_unit_label'; end if;
  begin
    if p_id is null then
      insert into private.stock_units (label, is_active, created_by) values (v_label, p_is_active, v_actor.id) returning * into v_unit;
    else
      update private.stock_units set label = v_label, is_active = p_is_active where id = p_id returning * into v_unit;
    end if;
  exception when unique_violation then
    raise exception using errcode = '23505', message = 'duplicate_unit_label';
  end;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.unit.save',
    jsonb_build_object('entity', 'unit', 'entity_id', v_unit.id, 'label', v_label, 'is_active', p_is_active));
  return private.sales_remember('stock.unit.save', p_request_id, v_payload, jsonb_build_object('id', v_unit.id));
end $$;

create function private.stock_save_expense_category(p_id uuid, p_label text, p_is_active boolean, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_category private.stock_expense_categories;
  v_label text := nullif(btrim(p_label), '');
  v_payload jsonb := jsonb_build_object('id', p_id, 'label', p_label, 'is_active', p_is_active);
  v_result jsonb;
begin
  if p_id is not null then
    select * into v_category from private.stock_expense_categories where id = p_id for update;
  end if;
  if v_actor.role <> 'executive' then raise exception using errcode = '42501', message = 'executive_required'; end if;
  if p_id is not null and v_category.id is null then raise exception using errcode = '42501', message = 'catalog_item_unavailable'; end if;
  v_result := private.sales_replay('stock.expense_category.save', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if v_label is null or length(v_label) > 100 or p_is_active is null then raise exception using errcode = '22023', message = 'invalid_expense_category'; end if;
  begin
    if p_id is null then
      insert into private.stock_expense_categories (label, is_active, created_by) values (v_label, p_is_active, v_actor.id) returning * into v_category;
    else
      update private.stock_expense_categories set label = v_label, is_active = p_is_active where id = p_id returning * into v_category;
    end if;
  exception when unique_violation then
    raise exception using errcode = '23505', message = 'duplicate_expense_category';
  end;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.expense_category.save',
    jsonb_build_object('entity', 'expense_category', 'entity_id', v_category.id, 'label', v_label, 'is_active', p_is_active));
  return private.sales_remember('stock.expense_category.save', p_request_id, v_payload, jsonb_build_object('id', v_category.id));
end $$;

create function private.stock_save_product(p_id uuid, p_name text, p_unit_id uuid, p_qty_decimals integer, p_is_active boolean, p_version bigint, p_request_id uuid)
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
  -- shortcut: no posting tables exist yet, so the unit is not frozen and qty_decimals may drop freely. B5 must refuse a unit change
  -- once the Product has Lots, and a qty_decimals below the precision already posted (contract §4), when it adds them.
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

create function private.stock_save_supplier(p_id uuid, p_name text, p_tax_id text, p_contact text, p_phone text, p_address text,
  p_is_active boolean, p_version bigint, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_supplier private.stock_suppliers;
  v_name text := nullif(btrim(p_name), '');
  v_tax_id text := nullif(btrim(p_tax_id), '');
  v_contact text := nullif(btrim(p_contact), '');
  v_phone text := nullif(btrim(p_phone), '');
  v_address text := nullif(btrim(p_address), '');
  v_payload jsonb := jsonb_build_object('id', p_id, 'name', p_name, 'tax_id', p_tax_id, 'contact', p_contact, 'phone', p_phone,
    'address', p_address, 'is_active', p_is_active, 'version', p_version);
  v_result jsonb;
begin
  if p_id is not null then
    select * into v_supplier from private.stock_suppliers where id = p_id for update;
  end if;
  if not (private.sales_allowed('stock.supplier.maintain') and private.sales_allowed('stock.view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  if p_id is not null and v_supplier.id is null then raise exception using errcode = '42501', message = 'catalog_item_unavailable'; end if;
  v_result := private.sales_replay('stock.supplier.save', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if p_id is not null and p_version is distinct from v_supplier.version then raise exception using errcode = 'PT409', message = 'stale_supplier'; end if;
  if v_name is null or length(v_name) > 200 or length(v_tax_id) > 30 or length(v_contact) > 200 or length(v_phone) > 50
    or length(v_address) > 500 or p_is_active is null then
    raise exception using errcode = '22023', message = 'invalid_supplier';
  end if;
  if p_id is null then
    insert into private.stock_suppliers (name, tax_id, contact, phone, address, is_active, created_by)
    values (v_name, v_tax_id, v_contact, v_phone, v_address, p_is_active, v_actor.id) returning * into v_supplier;
  else
    update private.stock_suppliers set name = v_name, tax_id = v_tax_id, contact = v_contact, phone = v_phone, address = v_address,
      is_active = p_is_active, version = version + 1
    where id = p_id returning * into v_supplier;
  end if;
  -- The audit row names the changed entity and its name; contact details stay out of the event log.
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.supplier.save',
    jsonb_build_object('entity', 'supplier', 'entity_id', v_supplier.id, 'name', v_name, 'is_active', p_is_active));
  return private.sales_remember('stock.supplier.save', p_request_id, v_payload,
    jsonb_build_object('id', v_supplier.id, 'version', v_supplier.version));
end $$;

-- Every row with its is_active flag (B3 precedent), so the screen can reactivate; pickers in later tasks keep the active ones.
-- No cost field exists on these tables. shortcut: no paging, the catalog is ~2000 rows after the import; page it when the screen lags.
create function private.stock_catalog() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
begin
  if not private.sales_allowed('stock.view') then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  return jsonb_build_object(
    'units', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'label', u.label, 'is_active', u.is_active)
      order by lower(u.label), u.id) from private.stock_units u), '[]'::jsonb),
    'expense_categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label, 'is_active', c.is_active)
      order by lower(c.label), c.id) from private.stock_expense_categories c), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'unit_id', p.unit_id,
      'qty_decimals', p.qty_decimals, 'is_active', p.is_active, 'version', p.version)
      order by lower(p.name), p.id) from private.stock_products p), '[]'::jsonb),
    'suppliers', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'tax_id', s.tax_id, 'contact', s.contact,
      'phone', s.phone, 'address', s.address, 'is_active', s.is_active, 'version', s.version)
      order by lower(s.name), s.id) from private.stock_suppliers s), '[]'::jsonb));
end $$;

create function public.stock_save_unit(p_id uuid, p_label text, p_is_active boolean, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_save_unit(p_id, p_label, p_is_active, p_request_id) $$;
create function public.stock_save_expense_category(p_id uuid, p_label text, p_is_active boolean, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_save_expense_category(p_id, p_label, p_is_active, p_request_id) $$;
create function public.stock_save_product(p_id uuid, p_name text, p_unit_id uuid, p_qty_decimals integer, p_is_active boolean, p_version bigint, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_save_product(p_id, p_name, p_unit_id, p_qty_decimals, p_is_active, p_version, p_request_id) $$;
create function public.stock_save_supplier(p_id uuid, p_name text, p_tax_id text, p_contact text, p_phone text, p_address text,
  p_is_active boolean, p_version bigint, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_save_supplier(p_id, p_name, p_tax_id, p_contact, p_phone, p_address, p_is_active, p_version, p_request_id) $$;
create function public.stock_catalog() returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_catalog() $$;

revoke all on function
  private.stock_save_unit(uuid, text, boolean, uuid), public.stock_save_unit(uuid, text, boolean, uuid),
  private.stock_save_expense_category(uuid, text, boolean, uuid), public.stock_save_expense_category(uuid, text, boolean, uuid),
  private.stock_save_product(uuid, text, uuid, integer, boolean, bigint, uuid), public.stock_save_product(uuid, text, uuid, integer, boolean, bigint, uuid),
  private.stock_save_supplier(uuid, text, text, text, text, text, boolean, bigint, uuid), public.stock_save_supplier(uuid, text, text, text, text, text, boolean, bigint, uuid),
  private.stock_catalog(), public.stock_catalog()
  from public, anon, authenticated;
grant execute on function
  private.stock_save_unit(uuid, text, boolean, uuid), public.stock_save_unit(uuid, text, boolean, uuid),
  private.stock_save_expense_category(uuid, text, boolean, uuid), public.stock_save_expense_category(uuid, text, boolean, uuid),
  private.stock_save_product(uuid, text, uuid, integer, boolean, bigint, uuid), public.stock_save_product(uuid, text, uuid, integer, boolean, bigint, uuid),
  private.stock_save_supplier(uuid, text, text, text, text, text, boolean, bigint, uuid), public.stock_save_supplier(uuid, text, text, text, text, text, boolean, bigint, uuid),
  private.stock_catalog(), public.stock_catalog()
  to authenticated;

commit;

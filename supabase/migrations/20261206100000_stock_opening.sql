-- BKP Stock MVP B8 (contract-stock-mvp-2026-11-29 §7, §8.1, §9; ADR 0068 Decision 8): stock settings, the opening count and its Lots.
-- Tables are private like the catalog: no API role touches them, reads go through stock_opening_state. Every RPC here is Executive-only.
-- Not applied to any remote project.
begin;

create table private.stock_settings (
  id boolean primary key default true check (id),
  cutover_date date,
  vat_rate_bp integer not null default 700 check (vat_rate_bp between 0 and 10000),
  opening_confirmed_at timestamptz,
  -- Set by the first confirmed opening (B5 also sets it on the first bill). Never cleared, even if every count is reversed (contract §9).
  cutover_locked_at timestamptz,
  version bigint not null default 1
);
insert into private.stock_settings default values;

create table private.stock_openings (
  id uuid primary key default gen_random_uuid(),
  number text unique,
  state text not null default 'draft' check (state in ('draft', 'confirmed')),
  version bigint not null default 1,
  created_by uuid not null references public.staff(id),
  created_at timestamptz not null default now(),
  confirmed_by uuid references public.staff(id),
  confirmed_at timestamptz,
  replaces_opening_id uuid references private.stock_openings(id),
  reversed_at timestamptz,
  reversed_by uuid references public.staff(id),
  reversal_reason text check (length(reversal_reason) between 1 and 500),
  check ((state = 'confirmed') = (number is not null and confirmed_at is not null and confirmed_by is not null)),
  check ((reversed_at is null) = (reversed_by is null) and (reversed_at is null) = (reversal_reason is null)),
  check (reversed_at is null or state = 'confirmed')
);
create unique index stock_openings_one_draft_idx on private.stock_openings (state) where state = 'draft';
create unique index stock_openings_one_in_force_idx on private.stock_openings (state) where state = 'confirmed' and reversed_at is null;

create table private.stock_opening_lines (
  id uuid primary key default gen_random_uuid(),
  opening_id uuid not null references private.stock_openings(id) on delete cascade,
  line_no integer not null check (line_no > 0),
  product_id uuid not null references private.stock_products(id),
  quantity numeric(18,3) not null check (quantity > 0),
  pre_vat_cents bigint check (pre_vat_cents >= 0),
  vat_cents bigint not null default 0 check (vat_cents >= 0),
  unique (opening_id, line_no),
  unique (opening_id, product_id)
);

-- Shared with B5 (bill Lots) and B6 (issues). B8 creates only opening Lots.
create table private.stock_lots (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references private.stock_products(id),
  source text not null check (source in ('opening')),
  opening_line_id uuid references private.stock_opening_lines(id),
  quantity numeric(18,3) not null check (quantity > 0),
  pre_vat_cents bigint not null check (pre_vat_cents >= 0),
  vat_cents bigint not null check (vat_cents >= 0),
  open_qty numeric(18,3) not null check (open_qty >= 0 and open_qty <= quantity),
  open_pre_vat_cents bigint not null check (open_pre_vat_cents >= 0 and open_pre_vat_cents <= pre_vat_cents),
  open_vat_cents bigint not null check (open_vat_cents >= 0 and open_vat_cents <= vat_cents),
  fifo_at timestamptz not null,
  created_at timestamptz not null default now()
);
create unique index stock_lots_opening_line_idx on private.stock_lots (opening_line_id) where opening_line_id is not null;
-- FIFO order (B6): fifo_at, opening before bill, then id (contract §7). Sorting `source` as text would put 'bill' first, so B6 orders by
-- (source <> 'opening'): false (opening) sorts before true (bill).
create index stock_lots_fifo_idx on private.stock_lots (product_id, fifo_at, (source <> 'opening'), id) where open_qty > 0;

alter table private.stock_settings enable row level security;
alter table private.stock_openings enable row level security;
alter table private.stock_opening_lines enable row level security;
alter table private.stock_lots enable row level security;
revoke all on private.stock_settings, private.stock_openings, private.stock_opening_lines, private.stock_lots from public, anon, authenticated;

create function private.stock_set_cutover(p_date date, p_version bigint, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_settings private.stock_settings;
  v_payload jsonb := jsonb_build_object('date', p_date, 'version', p_version);
  v_result jsonb;
begin
  if v_actor.role <> 'executive' then raise exception using errcode = '42501', message = 'executive_required'; end if;
  select * into v_settings from private.stock_settings for update;
  v_result := private.sales_replay('stock.settings.cutover', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if p_version is distinct from v_settings.version then raise exception using errcode = 'PT409', message = 'stale_settings'; end if;
  if v_settings.cutover_locked_at is not null then raise exception using errcode = '22023', message = 'cutover_locked'; end if;
  if p_date is null then raise exception using errcode = '22023', message = 'invalid_cutover'; end if;
  update private.stock_settings set cutover_date = p_date, version = version + 1 where id returning * into v_settings;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.settings.cutover',
    jsonb_build_object('entity', 'settings', 'cutover_date', p_date));
  return private.sales_remember('stock.settings.cutover', p_request_id, v_payload, jsonb_build_object('version', v_settings.version));
end $$;

create function private.stock_set_vat_rate(p_rate_bp integer, p_version bigint, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_settings private.stock_settings;
  v_payload jsonb := jsonb_build_object('rate_bp', p_rate_bp, 'version', p_version);
  v_result jsonb;
begin
  if v_actor.role <> 'executive' then raise exception using errcode = '42501', message = 'executive_required'; end if;
  select * into v_settings from private.stock_settings for update;
  v_result := private.sales_replay('stock.settings.vat_rate', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if p_version is distinct from v_settings.version then raise exception using errcode = 'PT409', message = 'stale_settings'; end if;
  if p_rate_bp is null or p_rate_bp not between 0 and 10000 then raise exception using errcode = '22023', message = 'invalid_vat_rate'; end if;
  update private.stock_settings set vat_rate_bp = p_rate_bp, version = version + 1 where id returning * into v_settings;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.settings.vat_rate',
    jsonb_build_object('entity', 'settings', 'vat_rate_bp', p_rate_bp));
  return private.sales_remember('stock.settings.vat_rate', p_request_id, v_payload, jsonb_build_object('version', v_settings.version));
end $$;

-- p_lines: [{product_id, quantity, pre_vat_cents, vat_cents}]. Amounts are satang digit strings; pre_vat_cents may be null in a draft, vat_cents null means 0.
create function private.stock_save_opening_draft(p_id uuid, p_version bigint, p_lines jsonb, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_opening private.stock_openings;
  v_payload jsonb := jsonb_build_object('id', p_id, 'version', p_version, 'lines', p_lines);
  v_result jsonb;
  v_line jsonb;
  v_no integer := 0;
  v_seen uuid[] := '{}';
  v_product private.stock_products;
  v_product_id uuid;
  v_qty text;
  v_pre text;
  v_vat text;
begin
  if v_actor.role <> 'executive' then raise exception using errcode = '42501', message = 'executive_required'; end if;
  if p_id is not null then
    select * into v_opening from private.stock_openings where id = p_id for update;
    if v_opening.id is null then raise exception using errcode = '42501', message = 'opening_unavailable'; end if;
  end if;
  v_result := private.sales_replay('stock.opening.save', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if p_id is null then
    if exists (select 1 from private.stock_openings where state = 'draft') then
      raise exception using errcode = '22023', message = 'opening_draft_exists';
    end if;
  else
    if v_opening.state <> 'draft' then raise exception using errcode = '22023', message = 'opening_not_draft'; end if;
    if p_version is distinct from v_opening.version then raise exception using errcode = 'PT409', message = 'stale_opening'; end if;
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then raise exception using errcode = '22023', message = 'invalid_opening_lines'; end if;

  if p_id is null then
    begin
      insert into private.stock_openings (created_by) values (v_actor.id) returning * into v_opening;
    exception when unique_violation then
      raise exception using errcode = '22023', message = 'opening_draft_exists';
    end;
  else
    delete from private.stock_opening_lines where opening_id = v_opening.id;
    update private.stock_openings set version = version + 1 where id = v_opening.id returning * into v_opening;
  end if;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_no := v_no + 1;
    if jsonb_typeof(v_line) <> 'object' then raise exception using errcode = '22023', message = 'invalid_opening_lines'; end if;
    v_qty := v_line->>'quantity';
    v_pre := v_line->>'pre_vat_cents';
    v_vat := v_line->>'vat_cents';
    if coalesce(v_line->>'product_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception using errcode = '22023', message = 'invalid_opening_product';
    end if;
    v_product_id := (v_line->>'product_id')::uuid;
    select * into v_product from private.stock_products where id = v_product_id;
    if v_product.id is null or not v_product.is_active then raise exception using errcode = '22023', message = 'invalid_opening_product'; end if;
    if v_product_id = any (v_seen) then raise exception using errcode = '22023', message = 'duplicate_opening_product'; end if;
    v_seen := v_seen || v_product_id;
    if v_qty is null or v_qty !~ '^[0-9]{1,15}(\.[0-9]{1,3})?$' or v_qty::numeric <= 0
      or length(coalesce(substring(v_qty from '\.([0-9]+)$'), '')) > v_product.qty_decimals then
      raise exception using errcode = '22023', message = 'invalid_quantity';
    end if;
    if length(coalesce(v_pre, '')) > 15 or length(coalesce(v_vat, '')) > 15 then raise exception using errcode = '22023', message = 'invalid_money'; end if;
    insert into private.stock_opening_lines (opening_id, line_no, product_id, quantity, pre_vat_cents, vat_cents)
    values (v_opening.id, v_no, v_product_id, v_qty::numeric, private.sales_money(v_pre), coalesce(private.sales_money(v_vat), 0));
  end loop;

  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.opening.save',
    jsonb_build_object('entity', 'opening', 'entity_id', v_opening.id, 'line_count', v_no));
  return private.sales_remember('stock.opening.save', p_request_id, v_payload,
    jsonb_build_object('id', v_opening.id, 'version', v_opening.version));
end $$;

-- Lock order (contract §1a): settings row (serialises confirmations), the draft, the count being replaced, its Lots by id.
create function private.stock_confirm_opening(p_id uuid, p_version bigint, p_replaces_opening_id uuid, p_reason text, p_request_id uuid)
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
    -- shortcut: B8 has no issues, so no dependent_issues refusal here; B6 adds it before this reversal.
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

-- Internal: one count as the screen needs it. Not granted to any API role.
create function private.stock_opening_json(p_id uuid) returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', o.id, 'number', o.number, 'version', o.version, 'confirmed_at', o.confirmed_at, 'confirmed_by_name', s.full_name,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('product_id', l.product_id, 'product_name', p.name, 'unit_label', u.label,
        'qty_decimals', p.qty_decimals, 'quantity', l.quantity::text, 'pre_vat_cents', l.pre_vat_cents::text, 'vat_cents', l.vat_cents::text)
        order by l.line_no)
      from private.stock_opening_lines l join private.stock_products p on p.id = l.product_id join private.stock_units u on u.id = p.unit_id
      where l.opening_id = o.id), '[]'::jsonb),
    'line_count', (select count(*) from private.stock_opening_lines l where l.opening_id = o.id),
    'pre_vat_total', (select coalesce(sum(l.pre_vat_cents), 0)::text from private.stock_opening_lines l where l.opening_id = o.id),
    'vat_total', (select coalesce(sum(l.vat_cents), 0)::text from private.stock_opening_lines l where l.opening_id = o.id))
  from private.stock_openings o left join public.staff s on s.id = o.confirmed_by where o.id = p_id $$;

create function private.stock_opening_state() returns jsonb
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
    'draft', private.stock_opening_json((select id from private.stock_openings where state = 'draft')));
end $$;

create function public.stock_set_cutover(p_date date, p_version bigint, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_set_cutover(p_date, p_version, p_request_id) $$;
create function public.stock_set_vat_rate(p_rate_bp integer, p_version bigint, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_set_vat_rate(p_rate_bp, p_version, p_request_id) $$;
create function public.stock_save_opening_draft(p_id uuid, p_version bigint, p_lines jsonb, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_save_opening_draft(p_id, p_version, p_lines, p_request_id) $$;
create function public.stock_confirm_opening(p_id uuid, p_version bigint, p_replaces_opening_id uuid, p_reason text, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_confirm_opening(p_id, p_version, p_replaces_opening_id, p_reason, p_request_id) $$;
create function public.stock_opening_state() returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_opening_state() $$;

revoke all on function
  private.stock_set_cutover(date, bigint, uuid), public.stock_set_cutover(date, bigint, uuid),
  private.stock_set_vat_rate(integer, bigint, uuid), public.stock_set_vat_rate(integer, bigint, uuid),
  private.stock_save_opening_draft(uuid, bigint, jsonb, uuid), public.stock_save_opening_draft(uuid, bigint, jsonb, uuid),
  private.stock_confirm_opening(uuid, bigint, uuid, text, uuid), public.stock_confirm_opening(uuid, bigint, uuid, text, uuid),
  private.stock_opening_state(), public.stock_opening_state(), private.stock_opening_json(uuid)
  from public, anon, authenticated;
grant execute on function
  private.stock_set_cutover(date, bigint, uuid), public.stock_set_cutover(date, bigint, uuid),
  private.stock_set_vat_rate(integer, bigint, uuid), public.stock_set_vat_rate(integer, bigint, uuid),
  private.stock_save_opening_draft(uuid, bigint, jsonb, uuid), public.stock_save_opening_draft(uuid, bigint, jsonb, uuid),
  private.stock_confirm_opening(uuid, bigint, uuid, text, uuid), public.stock_confirm_opening(uuid, bigint, uuid, text, uuid),
  private.stock_opening_state(), public.stock_opening_state()
  to authenticated;

commit;

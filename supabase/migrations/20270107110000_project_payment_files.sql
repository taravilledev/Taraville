-- ADR 0094: evidence files of a project payment, as 20261206120000 does for bills: same private bucket, limits and storage policies.
-- Database only. A payment is posted at once, so detaching is like a confirmed bill: Executive with a reason.
begin;

-- Path <bill-uuid>/bill/<uuid>.<ext> or <payment-uuid>/payment/<uuid>.<ext>. Read: stock.cost_view. Write: also stock.receive, not reversed.
create or replace function private.stock_evidence_allowed(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_reversed timestamptz;
begin
  if p_name is null or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(bill|payment)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$' then return false; end if;
  if split_part(p_name, '/', 2) = 'bill' then
    select reversed_at into v_reversed from private.stock_bills where id = split_part(p_name, '/', 1)::uuid;
  else
    select reversed_at into v_reversed from private.project_payments where id = split_part(p_name, '/', 1)::uuid;
  end if;
  if not found or not private.sales_allowed('stock.cost_view') then return false; end if;
  if not p_write then return true; end if;
  return private.sales_allowed('stock.receive') and v_reversed is null;
end $$;

create table private.project_payment_files (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references private.project_payments(id),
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
create index project_payment_files_payment_idx on private.project_payment_files (payment_id);
alter table private.project_payment_files enable row level security;
revoke all on private.project_payment_files from public, anon, authenticated;

create function private.stock_attach_payment_file(p_payment_id uuid, p_path text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_payment private.project_payments;
  v_payload jsonb := jsonb_build_object('payment_id', p_payment_id, 'path', p_path);
  v_result jsonb;
  v_meta jsonb;
  v_id uuid;
begin
  if not (private.sales_allowed('stock.receive') and private.sales_allowed('stock.cost_view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  select * into v_payment from private.project_payments where id = p_payment_id for update;
  v_result := private.sales_replay('stock.payment.file.attach', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if v_payment.id is null then raise exception using errcode = '42501', message = 'payment_unavailable'; end if;
  if v_payment.reversed_at is not null then raise exception using errcode = '22023', message = 'payment_reversed'; end if;
  select metadata into v_meta from storage.objects where bucket_id = 'stock-evidence' and name = p_path;
  if not private.stock_evidence_allowed(p_path, false) or split_part(p_path, '/', 1) <> v_payment.id::text
    or split_part(p_path, '/', 2) <> 'payment' or v_meta is null or v_meta->>'mimetype' is null or v_meta->>'size' is null then
    raise exception using errcode = '22023', message = 'evidence_required';
  end if;
  if exists (select 1 from private.project_payment_files where path = p_path) then
    raise exception using errcode = '22023', message = 'file_already_attached';
  end if;
  insert into private.project_payment_files (payment_id, path, mime, size_bytes, attached_by)
  values (v_payment.id, p_path, v_meta->>'mimetype', (v_meta->>'size')::bigint, v_actor.id) returning id into v_id;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.payment.file.attach',
    jsonb_build_object('entity', 'project_payment', 'entity_id', v_payment.id, 'file_id', v_id, 'path', p_path));
  return private.sales_remember('stock.payment.file.attach', p_request_id, v_payload, jsonb_build_object('id', v_id));
end $$;

create function private.stock_detach_payment_file(p_file_id uuid, p_reason text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_payment private.project_payments;
  v_file private.project_payment_files;
  v_reason text := nullif(btrim(p_reason), '');
  v_payload jsonb := jsonb_build_object('file_id', p_file_id, 'reason', v_reason);
  v_result jsonb;
begin
  if not (private.sales_allowed('stock.receive') and private.sales_allowed('stock.cost_view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  select * into v_payment from private.project_payments where id = (select payment_id from private.project_payment_files where id = p_file_id) for update;
  v_result := private.sales_replay('stock.payment.file.detach', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  select * into v_file from private.project_payment_files where id = p_file_id for update;
  if v_file.id is null or v_payment.id is null then raise exception using errcode = '42501', message = 'file_unavailable'; end if;
  if v_payment.reversed_at is not null then raise exception using errcode = '22023', message = 'payment_reversed'; end if;
  if v_actor.role <> 'executive' then raise exception using errcode = '42501', message = 'executive_required'; end if;
  if v_reason is null or length(v_reason) > 500 then raise exception using errcode = '22023', message = 'invalid_reason'; end if;
  if v_file.detached_at is not null then raise exception using errcode = '22023', message = 'file_already_detached'; end if;
  update private.project_payment_files set detached_at = now(), detached_by = v_actor.id, detach_reason = v_reason where id = v_file.id;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.payment.file.detach',
    jsonb_build_object('entity', 'project_payment', 'entity_id', v_payment.id, 'file_id', v_file.id, 'path', v_file.path, 'reason', v_reason));
  return private.sales_remember('stock.payment.file.detach', p_request_id, v_payload, jsonb_build_object('id', v_file.id));
end $$;

-- What stock_bill returns as files, can_attach and can_detach, for one payment.
create function private.stock_payment_files(p_payment_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_payment private.project_payments;
  v_can_attach boolean;
begin
  if not private.sales_allowed('stock.cost_view') then raise exception using errcode = '42501', message = 'sales_permission_denied'; end if;
  select * into v_payment from private.project_payments where id = p_payment_id;
  if v_payment.id is null then raise exception using errcode = '42501', message = 'payment_unavailable'; end if;
  v_can_attach := v_payment.reversed_at is null and private.sales_allowed('stock.receive');
  return jsonb_build_object(
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'path', f.path, 'mime', f.mime, 'size_bytes', f.size_bytes,
        'attached_at', f.attached_at, 'attached_by_name', s.full_name) order by f.attached_at, f.id)
      from private.project_payment_files f left join public.staff s on s.id = f.attached_by
      where f.payment_id = v_payment.id and f.detached_at is null), '[]'::jsonb),
    'can_attach', v_can_attach, 'can_detach', v_can_attach and v_actor.role = 'executive');
end $$;

create function public.stock_attach_payment_file(p_payment_id uuid, p_path text, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_attach_payment_file(p_payment_id, p_path, p_request_id) $$;
create function public.stock_detach_payment_file(p_file_id uuid, p_reason text, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_detach_payment_file(p_file_id, p_reason, p_request_id) $$;
create function public.stock_payment_files(p_payment_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_payment_files(p_payment_id) $$;
revoke all on function
  private.stock_attach_payment_file(uuid, text, uuid), public.stock_attach_payment_file(uuid, text, uuid),
  private.stock_detach_payment_file(uuid, text, uuid), public.stock_detach_payment_file(uuid, text, uuid),
  private.stock_payment_files(uuid), public.stock_payment_files(uuid)
  from public, anon, authenticated;
grant execute on function
  private.stock_attach_payment_file(uuid, text, uuid), public.stock_attach_payment_file(uuid, text, uuid),
  private.stock_detach_payment_file(uuid, text, uuid), public.stock_detach_payment_file(uuid, text, uuid),
  private.stock_payment_files(uuid), public.stock_payment_files(uuid)
  to authenticated;
commit;

-- ADR 0080: two roles. Stored role `sale` = Staff (the business word); `executive` unchanged. The Stock-only role `staff` is retired.
-- Staff default = 20 capabilities with scope 'all'; refund.approve, receipt.cancel, contract.cancel, contract.amend and website.manage stay with the Executive; per-person rows still override in both directions.
-- Staff gets a job title (display label only). No function changes signature (no overloads). Latest bodies replaced: sales_default_actions and
-- sales_allowed 20261121120000/20261129100000, sales_set_capability 20261208100000, sales_capability_defaults 20261121120000, sales_bootstrap 20261208100000.
-- Apply this migration before the code (repo release order). sales_capability_defaults() still returns the retired key `staff` (empty) for one release so the previous
-- code's permissions page, which parses both keys, keeps working in between; drop the key in a later migration once the new code is live.
-- Not applied to any remote project. Rollback: restore those five bodies from the files named above, drop public.staff_set_job_title(uuid,text,uuid) and
-- private.staff_set_job_title(uuid,text,uuid), drop column public.staff.job_title, re-add 'staff' to staff_role_check and recreate policy staff_self_read
-- (using (id = (select auth.uid()) and is_active)). Step 1 changes no rows: it stops while a role 'staff' row exists, so each one is decided by hand first.
begin;

-- 1. Retire the Stock-only role. A silent conversion would hand customer data and money work to those people, so stop instead:
-- an Executive moves each remaining 'staff' row to 'sale' (and sets its per-person rows) before this migration runs. Expected 0 rows on prod (not verified).
do $$ begin
  if exists(select 1 from public.staff where role = 'staff') then
    raise exception 'retired_staff_role_rows_exist';
  end if;
end $$;
alter table public.staff drop constraint staff_role_check;
alter table public.staff add constraint staff_role_check check (role in ('sale', 'executive'));
-- staff_read (sale and executive read every staff row) already covers a user reading their own row.
drop policy staff_self_read on public.staff;

-- 2. Job title: a label, never a permission.
alter table public.staff add column job_title text check (job_title in ('sales', 'stock', 'marketing', 'accounting', 'other'));

-- 3. Defaults (20 actions). Literal list: the action CHECK on private.sales_capabilities minus the five Executive-held ones:
-- refund.approve, receipt.cancel, contract.cancel, contract.amend (money out / voiding documents) and website.manage (public bucket, no delete yet).
-- An Executive grants any of them per person.
create or replace function private.sales_default_actions(p_role text) returns text[]
language sql immutable set search_path = '' as $$
  select case when p_role = 'sale' then array[
      'case.view', 'case.create', 'case.edit', 'financial.view',
      'financial.prepare', 'financial.confirm', 'receipt.issue', 'refund.request',
      'refund.pay', 'contract.sign',
      'billing.issue', 'acceptance.record', 'catalog.manage', 'stock.view',
      'stock.cost_view', 'stock.receive', 'stock.issue', 'stock.product.maintain',
      'stock.supplier.maintain', 'stock.project.maintain']
    else array[]::text[] end
$$;

-- Role allowlist is back to sale/executive for every action; a Staff default applies with scope all (no own-Lead condition).
create or replace function private.sales_allowed(p_action text,p_case_id uuid default null,p_lead_id uuid default null)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v_own boolean := false; v_cap private.sales_capabilities;
begin
  select role into v_role from public.staff where id = auth.uid() and is_active;
  if not found or v_role not in ('sale','executive') then return false; end if;
  if p_case_id is not null then
    select case when p_action in ('case.view','case.edit','acceptance.record') then c.responsible_id = auth.uid()
      else l.owner_id = auth.uid() end into v_own from private.sales_cases c join public.leads l on l.id = c.lead_id where c.id = p_case_id;
  elsif p_lead_id is not null then select owner_id = auth.uid() into v_own from public.leads where id = p_lead_id; end if;
  select * into v_cap from private.sales_capabilities where staff_id = auth.uid() and action = p_action;
  if found then return v_cap.enabled and (v_cap.scope = 'all' or coalesce(v_own,false)); end if;
  if v_role = 'executive' then return true; end if;
  return p_action = any(private.sales_default_actions(v_role));
end $$;

-- Same body as 20261208100000 without the stock_only_role block (there is no Stock-only role any more).
create or replace function private.sales_set_capability(p_staff_id uuid,p_action text,p_scope text,p_enabled boolean,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor public.staff; v_payload jsonb := jsonb_build_object('staff',p_staff_id,'action',p_action,'scope',p_scope,'enabled',p_enabled);
  v_result jsonb;
begin
  perform 1 from public.staff where id in (auth.uid(),p_staff_id) order by id for update;
  v_actor := private.sales_actor();
  if v_actor.role <> 'executive' then raise exception using errcode='42501',message='executive_required'; end if;
  if not exists(select 1 from public.staff where id = p_staff_id and is_active) then
    raise exception using errcode='22023',message='active_staff_required';
  end if;
  if p_action like 'stock.%' and p_scope is distinct from 'all' then
    raise exception using errcode='22023',message='stock_scope_all_only';
  end if;
  if p_action = 'website.manage' and p_scope is distinct from 'all' then
    raise exception using errcode='22023',message='website_scope_all_only';
  end if;
  v_result := private.sales_replay('capability.set',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  insert into private.sales_capabilities(staff_id,action,enabled,scope,changed_by)
    values(p_staff_id,p_action,p_enabled,p_scope,v_actor.id)
    on conflict(staff_id,action) do update set enabled = excluded.enabled,scope = excluded.scope,changed_by = excluded.changed_by,changed_at = now();
  insert into private.sales_events(actor_id,action,detail) values(v_actor.id,'capability.set',v_payload);
  return private.sales_remember('capability.set',p_request_id,v_payload,jsonb_build_object('ok',true));
end $$;

-- Staff is the only role with defaults; executives are handled before this list is read.
-- `staff` stays as an empty list for one release: the previous release's schema requires both keys (see the header).
create or replace function public.sales_capability_defaults() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.sales_actor();
  return jsonb_build_object('sale', to_jsonb(private.sales_default_actions('sale')), 'staff', '[]'::jsonb);
end $$;

-- Same body as 20261208100000 plus `job_title` on the actor and on every staff entry.
create or replace function private.sales_bootstrap() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actor public.staff := private.sales_actor(); v_cases jsonb; v_leads jsonb; v_customers jsonb;
  v_staff jsonb := '[]'; v_catalog jsonb := '[]'; v_can_create boolean;
begin
  select coalesce(jsonb_agg(x.value order by x.created_at desc),'[]') into v_cases from (
    select jsonb_build_object('id',c.id,'code',c.code,'brand',c.brand,'status',c.status,'version',c.version,
      'customer_name',c.customer_snapshot->>'full_name','lead_id',c.lead_id,
      'responsible_id',c.responsible_id,'can_finance',private.sales_allowed('financial.view',c.id)) as value,c.created_at
    from private.sales_cases c where private.sales_allowed('case.view',c.id) or private.sales_allowed('financial.view',c.id)
    order by c.created_at desc,c.id limit 100
  ) x;
  select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'brand',l.brand,'full_name',concat_ws(' ',l.first_name,l.last_name),
    'owner_id',l.owner_id,'project_id',p.id,'project_code',p.code) order by l.created_at desc),'[]') into v_leads
    from public.leads l left join public.projects p on p.lead_id = l.id and p.status = 'active'
    where l.closed_at is null and private.sales_allowed('case.create',null,l.id);
  v_can_create := jsonb_array_length(v_leads) > 0;
  select coalesce(jsonb_agg(jsonb_build_object('id',cu.id,'brand',cu.brand,'full_name',cu.full_name,'phone',cu.phone) order by cu.full_name),'[]')
    into v_customers from private.sales_customers cu where v_actor.role = 'executive' or cu.created_by = v_actor.id or exists (
      select 1 from private.sales_cases c where c.customer_id = cu.id
      and (private.sales_allowed('case.view',c.id) or private.sales_allowed('financial.view',c.id))
    );
  if v_can_create or private.sales_allowed('catalog.manage') or private.sales_allowed('website.manage') then
    select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'address',d.address,'is_active',d.is_active,'version',d.version,
      'units',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'code',u.code,'details',u.details,
        'list_price_cents',u.list_price_cents::text,'is_active',u.is_active,'version',u.version,
        'is_available',not exists(select 1 from private.sales_reservations r where r.unit_id = u.id and r.released_at is null)) order by u.code)
        from private.sales_units u where u.development_id = d.id),'[]')) order by d.name),'[]') into v_catalog from private.sales_developments d;
  end if;
  if v_actor.role = 'executive' then
    select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'full_name',s.full_name,'role',s.role,'job_title',s.job_title,'is_active',s.is_active,
      'capabilities',coalesce((select jsonb_agg(jsonb_build_object('action',g.action,'enabled',g.enabled,'scope',g.scope) order by g.action)
      from private.sales_capabilities g where g.staff_id = s.id),'[]')) order by s.full_name),'[]') into v_staff from public.staff s;
  end if;
  return jsonb_build_object('actor',jsonb_build_object('id',v_actor.id,'full_name',v_actor.full_name,'role',v_actor.role,'job_title',v_actor.job_title),
    'cases',v_cases,'leads',v_leads,'customers',v_customers,'developments',v_catalog,'staff',v_staff,
    'can_catalog',private.sales_allowed('catalog.manage'),'can_website',private.sales_allowed('website.manage'),
    'can_admin',v_actor.role = 'executive');
end $$;

-- 4. Job title RPC: Executive only, one event row with old and new value; null clears the label.
create function private.staff_set_job_title(p_staff_id uuid,p_job_title text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor public.staff; v_old text; v_payload jsonb := jsonb_build_object('staff',p_staff_id,'job_title',p_job_title);
  v_result jsonb;
begin
  perform 1 from public.staff where id in (auth.uid(),p_staff_id) order by id for update;
  v_actor := private.sales_actor();
  if v_actor.role <> 'executive' then raise exception using errcode='42501',message='executive_required'; end if;
  -- An inactive account may be titled before it is activated; only an unknown id is refused.
  if not exists(select 1 from public.staff where id = p_staff_id) then
    raise exception using errcode='22023',message='staff_not_found';
  end if;
  if p_job_title is not null and p_job_title not in ('sales','stock','marketing','accounting','other') then
    raise exception using errcode='22023',message='invalid_job_title';
  end if;
  v_result := private.sales_replay('staff.job_title',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  select job_title into v_old from public.staff where id = p_staff_id;
  update public.staff set job_title = p_job_title where id = p_staff_id;
  insert into private.sales_events(actor_id,action,detail)
    values(v_actor.id,'staff.job_title',v_payload || jsonb_build_object('old',v_old));
  return private.sales_remember('staff.job_title',p_request_id,v_payload,jsonb_build_object('ok',true));
end $$;
create function public.staff_set_job_title(p_staff_id uuid,p_job_title text,p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.staff_set_job_title(p_staff_id,p_job_title,p_request_id)
$$;
revoke all on function private.staff_set_job_title(uuid,text,uuid),public.staff_set_job_title(uuid,text,uuid) from public,anon,authenticated;
grant execute on function private.staff_set_job_title(uuid,text,uuid),public.staff_set_job_title(uuid,text,uuid) to authenticated;

commit;

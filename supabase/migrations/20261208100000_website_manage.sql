-- ADR 0078 §6-§7 / plan-website-content phase 3: the `website.manage` action and the public `website-media` bucket.
-- Executive holds it by default; it is grantable to Staff per person (ADR 0080: not in the Staff default).
-- Each replaced function keeps its signature (no overloads). Latest bodies: sales_set_capability 20261129120000, sales_bootstrap 20261102163220.
-- Not applied to any remote project. Undo, in order: drop policies website_media_insert, website_media_no_update, website_media_no_delete and
-- website_media_no_anon_write on storage.objects; drop function private.website_media_allowed(); remove bucket website-media (empty it with the Storage API first,
-- SQL cannot delete storage rows); delete sales_capabilities rows with action 'website.manage'; drop constraints sales_capabilities_website_scope_all and
-- sales_capabilities_action_check, then re-add the latter without 'website.manage'; restore sales_set_capability from 20261129120000 and sales_bootstrap from 20261102163220.
begin;

alter table private.sales_capabilities drop constraint sales_capabilities_action_check;
alter table private.sales_capabilities add constraint sales_capabilities_action_check check (action in (
  'case.view','case.create','case.edit','financial.view','financial.prepare',
  'financial.confirm','receipt.issue','receipt.cancel','refund.request',
  'refund.approve','refund.pay','contract.sign','contract.amend','contract.cancel',
  'billing.issue','acceptance.record','catalog.manage',
  'stock.view','stock.cost_view','stock.receive','stock.issue',
  'stock.product.maintain','stock.supplier.maintain','stock.project.maintain',
  'website.manage'
));
alter table private.sales_capabilities add constraint sales_capabilities_website_scope_all
  check (action <> 'website.manage' or scope = 'all');

-- Public bucket for marketing images (ADR 0078 §7): objects are readable by URL, but only website.manage holders may add one.
-- There is no select policy for anon, so listing stays refused; replacing or deleting an object is refused for everyone.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('website-media','website-media',true,5242880,array['image/jpeg','image/png','image/webp']) on conflict(id) do nothing;
do $$ begin
  if not exists(select 1 from storage.buckets where id = 'website-media' and public and file_size_limit = 5242880) then
    raise exception 'website_media_bucket_must_be_public_5mb';
  end if;
end $$;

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
  if p_action not like 'stock.%' and exists(select 1 from public.staff where id = p_staff_id and role = 'staff') then
    raise exception using errcode='22023',message='stock_only_role';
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

-- Change from 20261102163220: the catalog also loads for website.manage holders, and `can_website` is returned.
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
    select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'full_name',s.full_name,'role',s.role,'is_active',s.is_active,
      'capabilities',coalesce((select jsonb_agg(jsonb_build_object('action',g.action,'enabled',g.enabled,'scope',g.scope) order by g.action)
      from private.sales_capabilities g where g.staff_id = s.id),'[]')) order by s.full_name),'[]') into v_staff from public.staff s;
  end if;
  return jsonb_build_object('actor',jsonb_build_object('id',v_actor.id,'full_name',v_actor.full_name,'role',v_actor.role),
    'cases',v_cases,'leads',v_leads,'customers',v_customers,'developments',v_catalog,'staff',v_staff,
    'can_catalog',private.sales_allowed('catalog.manage'),'can_website',private.sales_allowed('website.manage'),
    'can_admin',v_actor.role = 'executive');
end $$;

-- Policies cannot call sales_allowed directly (no execute for authenticated), so they go through this definer wrapper.
create function private.website_media_allowed() returns boolean
language sql stable security definer set search_path = '' as $$ select private.sales_allowed('website.manage') $$;
revoke all on function private.website_media_allowed() from public, anon;
grant execute on function private.website_media_allowed() to authenticated;

create policy website_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'website-media' and private.website_media_allowed());
create policy website_media_no_update on storage.objects as restrictive for update to authenticated
  using (bucket_id <> 'website-media') with check (bucket_id <> 'website-media');
create policy website_media_no_delete on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'website-media');
create policy website_media_no_anon_write on storage.objects as restrictive for insert to anon
  with check (bucket_id <> 'website-media');

commit;

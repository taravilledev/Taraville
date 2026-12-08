-- ADR 0079 §3 / plan-website-content phase 2 (#124): a Plot may link to an active TARAVILLE House Model.
-- sales_save_unit gains p_house_model_id (no default, so no caller can unlink a Plot by leaving it out). When set, the RPC
-- writes the model code into details.model, so case snapshots and the Sales Summary keep reading the same key.
-- A Plot may keep a link to a model that was set inactive later; only a new link needs an active model.
-- No backfill: prod had no Developments or Plots on 2026-12-08. Unlinked Plots keep their typed details.model text.
-- Latest bodies replaced: sales_save_unit 20261102164503 (dropped first: new signature), sales_bootstrap 20261209100000 (adds units[].house_model_id).
-- Not applied to any remote project.
-- Rollback: restore sales_bootstrap from 20261209100000; drop both sales_save_unit(uuid,bigint,uuid,text,jsonb,text,boolean,uuid,uuid)
--   and recreate them from 20261102164503 with their grants; then drop column private.sales_units.house_model_id.
begin;

alter table private.sales_units add column house_model_id uuid references private.sales_house_models(id);
create index sales_units_house_model_idx on private.sales_units(house_model_id) where house_model_id is not null;

drop function public.sales_save_unit(uuid,bigint,uuid,text,jsonb,text,boolean,uuid);
drop function private.sales_save_unit(uuid,bigint,uuid,text,jsonb,text,boolean,uuid);

create function private.sales_save_unit(p_id uuid,p_expected_version bigint,p_development_id uuid,p_code text,p_details jsonb,
  p_list_price_cents text,p_is_active boolean,p_house_model_id uuid,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_row private.sales_units; v_result jsonb; v_model private.sales_house_models; v_details jsonb := p_details;
  v_payload jsonb := jsonb_build_object('id',p_id,'version',p_expected_version,'development',p_development_id,
    'code',p_code,'details',p_details,'price',p_list_price_cents,'active',p_is_active,'model',p_house_model_id);
begin
  perform private.sales_require('catalog.manage');
  v_result := private.sales_replay('unit.save',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if p_id is not null then
    select * into v_row from private.sales_units where id = p_id for update;
    if not found then raise exception using errcode='22023',message='unit_unavailable'; end if;
  end if;
  if p_house_model_id is not null then
    select * into v_model from private.sales_house_models where id = p_house_model_id;
    if not found or v_model.brand <> 'TARAVILLE' or (not v_model.is_active and p_house_model_id is distinct from v_row.house_model_id) then
      raise exception using errcode='22023',message='unit_house_model_invalid';
    end if;
    v_details := coalesce(p_details,'{}'::jsonb) || jsonb_build_object('model',v_model.code);
  end if;
  if p_id is null then
    if p_expected_version is not null then raise exception using errcode='22023',message='invalid_version'; end if;
    if not exists(select 1 from private.sales_developments where id = p_development_id and is_active) then
      raise exception using errcode='22023',message='development_unavailable';
    end if;
    insert into private.sales_units(development_id,code,details,list_price_cents,is_active,house_model_id,created_by)
      values(p_development_id,btrim(p_code),v_details,private.sales_money(p_list_price_cents),p_is_active,p_house_model_id,auth.uid()) returning * into v_row;
  else
    if p_expected_version is distinct from v_row.version then raise exception using errcode='PT409',message='stale_unit'; end if;
    if v_row.development_id is distinct from p_development_id then raise exception using errcode='22023',message='unit_development_immutable'; end if;
    update private.sales_units set code = btrim(p_code),details = v_details,list_price_cents = private.sales_money(p_list_price_cents),
      is_active = p_is_active,house_model_id = p_house_model_id,version = version + 1 where id = p_id returning * into v_row;
  end if;
  insert into private.sales_events(actor_id,action,detail) values(auth.uid(),'unit.save',jsonb_build_object('id',v_row.id));
  return private.sales_remember('unit.save',p_request_id,v_payload,jsonb_build_object('id',v_row.id,'version',v_row.version));
end $$;

create function public.sales_save_unit(p_id uuid,p_expected_version bigint,p_development_id uuid,p_code text,p_details jsonb,
  p_list_price_cents text,p_is_active boolean,p_house_model_id uuid,p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.sales_save_unit(p_id,p_expected_version,p_development_id,p_code,p_details,p_list_price_cents,p_is_active,p_house_model_id,p_request_id)
$$;
revoke all on function private.sales_save_unit(uuid,bigint,uuid,text,jsonb,text,boolean,uuid,uuid),
  public.sales_save_unit(uuid,bigint,uuid,text,jsonb,text,boolean,uuid,uuid) from public,anon,authenticated;
grant execute on function private.sales_save_unit(uuid,bigint,uuid,text,jsonb,text,boolean,uuid,uuid),
  public.sales_save_unit(uuid,bigint,uuid,text,jsonb,text,boolean,uuid,uuid) to authenticated;

-- Change from 20261209100000: each unit also returns house_model_id.
create or replace function private.sales_bootstrap() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actor public.staff := private.sales_actor(); v_cases jsonb; v_leads jsonb; v_customers jsonb;
  v_staff jsonb := '[]'; v_catalog jsonb := '[]'; v_models jsonb := '[]'; v_can_create boolean;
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
      'units',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'code',u.code,'details',u.details,'house_model_id',u.house_model_id,
        'list_price_cents',u.list_price_cents::text,'is_active',u.is_active,'version',u.version,
        'is_available',not exists(select 1 from private.sales_reservations r where r.unit_id = u.id and r.released_at is null)) order by u.code)
        from private.sales_units u where u.development_id = d.id),'[]')) order by d.name),'[]') into v_catalog from private.sales_developments d;
    select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'brand',m.brand,'code',m.code,'name',m.name,'series',m.series,'storeys',m.storeys,
      'bedrooms',m.bedrooms,'bathrooms',m.bathrooms,'parking',m.parking,'usable_area_m2',m.usable_area_m2::text,'min_land_wah2',m.min_land_wah2::text,
      'frontage_m',m.frontage_m::text,'depth_m',m.depth_m::text,'is_active',m.is_active,'is_published',m.published_at is not null,'version',m.version)
      order by m.brand,m.code),'[]') into v_models from private.sales_house_models m;
  end if;
  if v_actor.role = 'executive' then
    select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'full_name',s.full_name,'role',s.role,'job_title',s.job_title,'is_active',s.is_active,
      'capabilities',coalesce((select jsonb_agg(jsonb_build_object('action',g.action,'enabled',g.enabled,'scope',g.scope) order by g.action)
      from private.sales_capabilities g where g.staff_id = s.id),'[]')) order by s.full_name),'[]') into v_staff from public.staff s;
  end if;
  return jsonb_build_object('actor',jsonb_build_object('id',v_actor.id,'full_name',v_actor.full_name,'role',v_actor.role,'job_title',v_actor.job_title),
    'cases',v_cases,'leads',v_leads,'customers',v_customers,'developments',v_catalog,'house_models',v_models,'staff',v_staff,
    'can_catalog',private.sales_allowed('catalog.manage'),'can_website',private.sales_allowed('website.manage'),
    'can_admin',v_actor.role = 'executive');
end $$;

commit;

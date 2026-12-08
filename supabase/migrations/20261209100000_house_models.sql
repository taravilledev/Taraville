-- ADR 0079 / plan-website-content phase 1 (#123): House Model as a per-brand catalog record, saved under catalog.manage.
-- published_at stays null until phase 4 marks the first publication; from then on brand and code are fixed (the code is the public slug).
-- Latest body replaced: sales_bootstrap 20261208110000 (same signature, adds `house_models`).
-- Not applied to any remote project. Rollback: restore sales_bootstrap from 20261208110000, then drop public.sales_save_house_model,
-- private.sales_save_house_model and table private.sales_house_models (no other object references them yet).
begin;

create table private.sales_house_models (
  id uuid primary key default gen_random_uuid(),
  brand text not null check (brand in ('BAAN_KUNAPAP','TARAVILLE')),
  code text not null check (code ~ '^[A-Za-z0-9-]{1,40}$'),
  name text not null check (length(btrim(name)) between 1 and 200),
  series text not null default '' check (length(series) <= 100),
  storeys smallint check (storeys between 1 and 10),
  bedrooms smallint check (bedrooms between 0 and 50),
  bathrooms smallint check (bathrooms between 0 and 50),
  parking smallint check (parking between 0 and 50),
  usable_area_m2 numeric(10,2) check (usable_area_m2 > 0),
  min_land_wah2 numeric(10,2) check (min_land_wah2 > 0),
  frontage_m numeric(8,2) check (frontage_m > 0),
  depth_m numeric(8,2) check (depth_m > 0),
  is_active boolean not null default true,
  published_at timestamptz,
  version bigint not null default 1 check (version > 0),
  created_by uuid not null references public.staff(id),
  created_at timestamptz not null default now()
);
-- The public slug is the lowercased code, so C101 and c101 must not both exist in one brand.
create unique index sales_house_models_brand_code_key on private.sales_house_models(brand, lower(code));
alter table private.sales_house_models enable row level security;
revoke all on table private.sales_house_models from public,anon,authenticated;

create function private.sales_save_house_model(p_id uuid,p_expected_version bigint,p_brand text,p_code text,p_name text,p_series text,
  p_storeys integer,p_bedrooms integer,p_bathrooms integer,p_parking integer,p_usable_area_m2 numeric,p_min_land_wah2 numeric,
  p_frontage_m numeric,p_depth_m numeric,p_is_active boolean,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_row private.sales_house_models; v_result jsonb; v_code text := btrim(p_code);
  v_payload jsonb := jsonb_build_object('id',p_id,'version',p_expected_version,'brand',p_brand,'code',p_code,'name',p_name,'series',p_series,
    'storeys',p_storeys,'bedrooms',p_bedrooms,'bathrooms',p_bathrooms,'parking',p_parking,'usable_area',p_usable_area_m2,
    'min_land',p_min_land_wah2,'frontage',p_frontage_m,'depth',p_depth_m,'active',p_is_active);
begin
  perform private.sales_require('catalog.manage');
  v_result := private.sales_replay('house_model.save',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_code is null or v_code !~ '^[A-Za-z0-9-]{1,40}$' then raise exception using errcode='22023',message='invalid_house_model_code'; end if;
  if p_id is null then
    if p_expected_version is not null then raise exception using errcode='22023',message='invalid_version'; end if;
  else
    select * into v_row from private.sales_house_models where id = p_id for update;
    if not found then raise exception using errcode='22023',message='house_model_unavailable'; end if;
    if p_expected_version is distinct from v_row.version then raise exception using errcode='PT409',message='stale_house_model'; end if;
    if v_row.published_at is not null and (p_brand is distinct from v_row.brand or v_code is distinct from v_row.code) then
      raise exception using errcode='22023',message='house_model_code_locked';
    end if;
  end if;
  if exists(select 1 from private.sales_house_models where brand = p_brand and lower(code) = lower(v_code) and id is distinct from p_id) then
    raise exception using errcode='22023',message='duplicate_house_model_code';
  end if;
  if p_id is null then
    insert into private.sales_house_models(brand,code,name,series,storeys,bedrooms,bathrooms,parking,usable_area_m2,min_land_wah2,frontage_m,depth_m,is_active,created_by)
      values(p_brand,v_code,btrim(p_name),btrim(coalesce(p_series,'')),p_storeys,p_bedrooms,p_bathrooms,p_parking,p_usable_area_m2,p_min_land_wah2,
        p_frontage_m,p_depth_m,p_is_active,auth.uid()) returning * into v_row;
  else
    update private.sales_house_models set brand = p_brand,code = v_code,name = btrim(p_name),series = btrim(coalesce(p_series,'')),storeys = p_storeys,
      bedrooms = p_bedrooms,bathrooms = p_bathrooms,parking = p_parking,usable_area_m2 = p_usable_area_m2,min_land_wah2 = p_min_land_wah2,
      frontage_m = p_frontage_m,depth_m = p_depth_m,is_active = p_is_active,version = version + 1
      where id = p_id returning * into v_row;
  end if;
  insert into private.sales_events(actor_id,action,detail) values(auth.uid(),'house_model.save',jsonb_build_object('id',v_row.id));
  return private.sales_remember('house_model.save',p_request_id,v_payload,jsonb_build_object('id',v_row.id,'version',v_row.version));
end $$;

create function public.sales_save_house_model(p_id uuid,p_expected_version bigint,p_brand text,p_code text,p_name text,p_series text,
  p_storeys integer,p_bedrooms integer,p_bathrooms integer,p_parking integer,p_usable_area_m2 numeric,p_min_land_wah2 numeric,
  p_frontage_m numeric,p_depth_m numeric,p_is_active boolean,p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.sales_save_house_model(p_id,p_expected_version,p_brand,p_code,p_name,p_series,p_storeys,p_bedrooms,p_bathrooms,p_parking,
    p_usable_area_m2,p_min_land_wah2,p_frontage_m,p_depth_m,p_is_active,p_request_id)
$$;
revoke all on function private.sales_save_house_model(uuid,bigint,text,text,text,text,integer,integer,integer,integer,numeric,numeric,numeric,numeric,boolean,uuid),
  public.sales_save_house_model(uuid,bigint,text,text,text,text,integer,integer,integer,integer,numeric,numeric,numeric,numeric,boolean,uuid) from public,anon,authenticated;
grant execute on function private.sales_save_house_model(uuid,bigint,text,text,text,text,integer,integer,integer,integer,numeric,numeric,numeric,numeric,boolean,uuid),
  public.sales_save_house_model(uuid,bigint,text,text,text,text,integer,integer,integer,integer,numeric,numeric,numeric,numeric,boolean,uuid) to authenticated;

-- Change from 20261208110000: `house_models` is returned to the same readers as the Developments catalog.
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
      'units',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'code',u.code,'details',u.details,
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

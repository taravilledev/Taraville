-- ADR 0078 §4 / plan-website-content phase 5a (#127): public read RPCs for House Models, callable with the anon key.
-- Only visible items (content published and model active) and only the fields listed below; no internal id field.
-- Image paths are website-media object names and contain the item's uuid folder; the site builds
-- <supabase url>/storage/v1/object/public/website-media/<path>. Bucket objects sit outside this audit (ADR 0078 §7).
-- No existing function is replaced. Not applied to any remote project.
-- Rollback: drop function public.web_house_model(text,text), public.web_house_models(text), private.web_house_model_json(uuid,boolean).
begin;

-- One whitelisted object per House Model; p_full adds the detail-page fields.
create function private.web_house_model_json(p_id uuid,p_full boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'slug',lower(m.code),'code',m.code,'brand',m.brand,'name',m.name,'series',nullif(m.series,''),
    'storeys',m.storeys,'bedrooms',m.bedrooms,'bathrooms',m.bathrooms,'parking',m.parking,
    'usable_area_m2',m.usable_area_m2,'min_land_wah2',m.min_land_wah2,
    'tagline',nullif(w.tagline,''),'starting_price',round(w.starting_price_cents / 100.0,2),
    'hero',(select jsonb_build_object('path',i->>'path','alt',i->>'alt','caption',i->>'caption')
      from jsonb_array_elements(w.images) with ordinality x(i,n) order by (i->>'kind') <> 'hero', n limit 1)))
    || case when p_full then jsonb_strip_nulls(jsonb_build_object(
      'frontage_m',m.frontage_m,'depth_m',m.depth_m,'description',w.description,'highlights',to_jsonb(w.highlights),
      'images',(select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('path',i->>'path','kind',i->>'kind','alt',i->>'alt',
        'caption',nullif(i->>'caption',''),'floor',i->'floor')) order by n),'[]') from jsonb_array_elements(w.images) with ordinality x(i,n))))
      else '{}'::jsonb end
  from private.sales_house_models m join private.sales_web_house_models w on w.house_model_id = m.id
  where m.id = p_id
$$;
revoke all on function private.web_house_model_json(uuid,boolean) from public,anon,authenticated;

create function public.web_house_models(p_brand text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(private.web_house_model_json(m.id,false) order by m.series,m.code),'[]')
  from private.sales_house_models m join private.sales_web_house_models w on w.house_model_id = m.id
  where m.brand = p_brand and m.is_active and w.status = 'published'
$$;

-- null when the model does not exist or is not visible, so the site can answer 404 without telling the cases apart.
create function public.web_house_model(p_brand text,p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.web_house_model_json(m.id,true)
  from private.sales_house_models m join private.sales_web_house_models w on w.house_model_id = m.id
  where m.brand = p_brand and lower(m.code) = lower(btrim(p_slug)) and m.is_active and w.status = 'published'
$$;

revoke all on function public.web_house_models(text), public.web_house_model(text,text) from public;
grant execute on function public.web_house_models(text), public.web_house_model(text,text) to anon, authenticated;

commit;

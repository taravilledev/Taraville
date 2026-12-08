-- ADR 0078 §4 / plan-website-content phase 5b (#128): public read RPCs for Developments and their Plots, callable with the anon key.
-- Visible = web content published and Development active; only active Plots of a visible Development are listed.
-- Plot rows carry code, Public Plot Status and the House Model slug (only when that model is itself visible); no price per Plot,
-- no customer field, no internal id field. Image paths are website-media object names and contain the Development uuid folder (same
-- trade-off as 5a, accepted in ADR 0078). No existing function is replaced. Not applied to any remote project.
-- Rollback: drop function public.web_development(text), public.web_developments(), private.web_development_json(uuid,boolean),
--           private.web_plot_status(uuid).
begin;

-- Public Plot Status (plan rules): sold beats reserved beats available.
create function private.web_plot_status(p_unit_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists(select 1 from private.sales_cases c where c.unit_id = p_unit_id and c.status in ('contracted','completed')) then 'sold'
    when exists(select 1 from private.sales_reservations r where r.unit_id = p_unit_id and r.released_at is null) then 'reserved'
    else 'available' end
$$;
revoke all on function private.web_plot_status(uuid) from public,anon,authenticated;

-- One whitelisted object per Development; p_full adds the detail-page fields and the Plot rows.
create function private.web_development_json(p_id uuid,p_full boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'slug',w.slug,'name',d.name,'address',nullif(d.address,''),'tagline',nullif(w.tagline,''),
    'starting_price',(select round(min(u.list_price_cents) / 100.0,2) from private.sales_units u
      where u.development_id = d.id and u.is_active and private.web_plot_status(u.id) = 'available'),
    'hero',(select jsonb_build_object('path',i->>'path','alt',i->>'alt','caption',i->>'caption')
      from jsonb_array_elements(w.images) with ordinality x(i,n) order by (i->>'kind') <> 'hero', n limit 1)))
    || case when p_full then jsonb_strip_nulls(jsonb_build_object(
      'description',w.description,'highlights',to_jsonb(w.highlights),'facilities',to_jsonb(w.facilities),'map_url',w.map_url,
      'images',(select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('path',i->>'path','kind',i->>'kind','alt',i->>'alt',
        'caption',nullif(i->>'caption',''))) order by n),'[]') from jsonb_array_elements(w.images) with ordinality x(i,n)),
      'plots',(select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('code',u.code,'house_model_slug',
          (select lower(m.code) from private.sales_house_models m join private.sales_web_house_models mw on mw.house_model_id = m.id
            where m.id = u.house_model_id and m.is_active and mw.status = 'published'),
          'status',private.web_plot_status(u.id))) order by u.code),'[]')
        from private.sales_units u where u.development_id = d.id and u.is_active)))
      else '{}'::jsonb end
  from private.sales_developments d join private.sales_web_developments w on w.development_id = d.id
  where d.id = p_id
$$;
revoke all on function private.web_development_json(uuid,boolean) from public,anon,authenticated;

create function public.web_developments() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(private.web_development_json(d.id,false) order by d.name),'[]')
  from private.sales_developments d join private.sales_web_developments w on w.development_id = d.id
  where d.is_active and w.status = 'published'
$$;

-- null when the Development does not exist or is not visible, so the site can answer 404 without telling the cases apart.
create function public.web_development(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.web_development_json(d.id,true)
  from private.sales_developments d join private.sales_web_developments w on w.development_id = d.id
  where w.slug = lower(btrim(p_slug)) and d.is_active and w.status = 'published'
$$;

revoke all on function public.web_developments(), public.web_development(text) from public;
grant execute on function public.web_developments(), public.web_development(text) to anon, authenticated;

commit;

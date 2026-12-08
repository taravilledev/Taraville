-- ADR 0078 / plan-website-content phase 4 (#126): web content for House Models and Developments, saved under website.manage.
-- Content rows carry their own version, so a catalog save and a web save on the same item never conflict (ADR 0078 §9).
-- A Development's site plan is an image with kind 'site_plan', so one image list covers every picture.
-- The first publication of a House Model sets sales_house_models.published_at, which locks its brand and code (phase 1).
-- No existing function is replaced. Not applied to any remote project.
-- Rollback: drop public/private.sales_save_web_content, public/private.sales_web_contents, private.sales_web_images,
--   then tables private.sales_web_house_models and private.sales_web_developments.
begin;

create table private.sales_web_house_models (
  house_model_id uuid primary key references private.sales_house_models(id),
  status text not null default 'draft' check (status in ('draft','published','hidden')),
  tagline text not null default '' check (length(tagline) <= 200),
  description text not null default '' check (length(description) <= 5000),
  highlights text[] not null default '{}' check (cardinality(highlights) <= 20),
  starting_price_cents bigint check (starting_price_cents > 0),
  images jsonb not null default '[]' check (jsonb_typeof(images) = 'array'),
  version bigint not null default 1 check (version > 0),
  updated_by uuid not null references public.staff(id),
  updated_at timestamptz not null default now()
);
create table private.sales_web_developments (
  development_id uuid primary key references private.sales_developments(id),
  status text not null default 'draft' check (status in ('draft','published','hidden')),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 80),
  tagline text not null default '' check (length(tagline) <= 200),
  description text not null default '' check (length(description) <= 5000),
  highlights text[] not null default '{}' check (cardinality(highlights) <= 20),
  map_url text check (map_url ~ '^https://\S+$' and length(map_url) <= 2000),
  facilities text[] not null default '{}' check (cardinality(facilities) <= 30),
  images jsonb not null default '[]' check (jsonb_typeof(images) = 'array'),
  version bigint not null default 1 check (version > 0),
  updated_by uuid not null references public.staff(id),
  updated_at timestamptz not null default now()
);
create unique index sales_web_developments_slug_key on private.sales_web_developments(slug);
alter table private.sales_web_house_models enable row level security;
alter table private.sales_web_developments enable row level security;
revoke all on table private.sales_web_house_models, private.sales_web_developments from public,anon,authenticated;

-- Each image must be an uploaded website-media object under <folder>/<item id>/; a blank alt becomes "<item name> <caption>" (ADR 0078 §7).
create function private.sales_web_images(p_images jsonb,p_folder text,p_target_id uuid,p_kinds text[],p_name text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_item jsonb; v_out jsonb := '[]'; v_path text; v_kind text; v_caption text; v_alt text; v_floor text;
begin
  if p_images is null then return '[]'; end if;
  if jsonb_typeof(p_images) <> 'array' or jsonb_array_length(p_images) > 40 then
    raise exception using errcode='22023',message='invalid_web_image';
  end if;
  for v_item in select value from jsonb_array_elements(p_images) loop
    v_path := case when jsonb_typeof(v_item) = 'object' then v_item->>'path' end;
    v_kind := v_item->>'kind'; v_floor := nullif(v_item->>'floor','');
    v_caption := btrim(coalesce(v_item->>'caption','')); v_alt := btrim(coalesce(v_item->>'alt',''));
    if v_path is null or v_path !~ ('^' || p_folder || '/' || p_target_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')
      or v_kind is null or not (v_kind = any(p_kinds)) or length(v_caption) > 200 or length(v_alt) > 300
      or (v_kind = 'plan' and v_floor is not null and v_floor !~ '^[1-9][0-9]?$')
      or not exists(select 1 from storage.objects o where o.bucket_id = 'website-media' and o.name = v_path) then
      raise exception using errcode='22023',message='invalid_web_image';
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object('path',v_path,'kind',v_kind,'caption',v_caption,
      'alt',case when v_alt = '' then btrim(p_name || ' ' || v_caption) else v_alt end,
      'floor',case when v_kind = 'plan' then v_floor::integer end));
  end loop;
  return v_out;
end $$;
revoke all on function private.sales_web_images(jsonb,text,uuid,text[],text) from public,anon,authenticated;

create function private.sales_save_web_content(p_kind text,p_target_id uuid,p_expected_version bigint,p_status text,p_slug text,
  p_tagline text,p_description text,p_highlights text[],p_starting_price_cents text,p_map_url text,p_facilities text[],p_images jsonb,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_result jsonb; v_name text; v_version bigint; v_images jsonb;
  v_tagline text := btrim(coalesce(p_tagline,'')); v_description text := btrim(coalesce(p_description,''));
  v_highlights text[] := coalesce(p_highlights,'{}'); v_facilities text[] := coalesce(p_facilities,'{}');
  v_slug text := lower(btrim(p_slug)); v_map text := nullif(btrim(p_map_url),'');
  v_payload jsonb := jsonb_build_object('kind',p_kind,'target',p_target_id,'version',p_expected_version,'status',p_status,'slug',p_slug,
    'tagline',p_tagline,'description',p_description,'highlights',p_highlights,'price',p_starting_price_cents,'map',p_map_url,
    'facilities',p_facilities,'images',p_images);
begin
  perform private.sales_require('website.manage');
  v_result := private.sales_replay('web_content.save',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if p_status is null or p_status not in ('draft','published','hidden') or length(v_tagline) > 200 or length(v_description) > 5000
    or cardinality(v_highlights) > 20 or exists(select 1 from unnest(v_highlights) h where length(btrim(h)) not between 1 and 200) then
    raise exception using errcode='22023',message='invalid_web_content';
  end if;
  if p_kind = 'house_model' then
    select m.name into v_name from private.sales_house_models m where m.id = p_target_id for update;
    if not found then raise exception using errcode='22023',message='web_target_unavailable'; end if;
    if p_starting_price_cents is not null and p_starting_price_cents !~ '^[1-9][0-9]{0,17}$' then
      raise exception using errcode='22023',message='invalid_web_content';
    end if;
    v_images := private.sales_web_images(p_images,'house-models',p_target_id,array['hero','gallery','plan'],v_name);
    select w.version into v_version from private.sales_web_house_models w where w.house_model_id = p_target_id for update;
    if p_expected_version is distinct from v_version then raise exception using errcode='PT409',message='stale_web_content'; end if;
    if v_version is null then
      insert into private.sales_web_house_models(house_model_id,status,tagline,description,highlights,starting_price_cents,images,updated_by)
        values(p_target_id,p_status,v_tagline,v_description,v_highlights,p_starting_price_cents::bigint,v_images,auth.uid()) returning version into v_version;
    else
      update private.sales_web_house_models set status = p_status,tagline = v_tagline,description = v_description,highlights = v_highlights,
        starting_price_cents = p_starting_price_cents::bigint,images = v_images,version = version + 1,updated_by = auth.uid(),updated_at = now()
        where house_model_id = p_target_id returning version into v_version;
    end if;
    if p_status = 'published' then
      update private.sales_house_models set published_at = now() where id = p_target_id and published_at is null;
    end if;
  elsif p_kind = 'development' then
    select d.name into v_name from private.sales_developments d where d.id = p_target_id for update;
    if not found then raise exception using errcode='22023',message='web_target_unavailable'; end if;
    if v_slug is null or v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(v_slug) > 80 then
      raise exception using errcode='22023',message='invalid_web_slug';
    end if;
    if (v_map is not null and (v_map !~ '^https://\S+$' or length(v_map) > 2000)) or cardinality(v_facilities) > 30
      or exists(select 1 from unnest(v_facilities) f where length(btrim(f)) not between 1 and 200) then
      raise exception using errcode='22023',message='invalid_web_content';
    end if;
    if exists(select 1 from private.sales_web_developments w where w.slug = v_slug and w.development_id <> p_target_id) then
      raise exception using errcode='22023',message='duplicate_web_slug';
    end if;
    v_images := private.sales_web_images(p_images,'developments',p_target_id,array['hero','gallery','site_plan'],v_name);
    select w.version into v_version from private.sales_web_developments w where w.development_id = p_target_id for update;
    if p_expected_version is distinct from v_version then raise exception using errcode='PT409',message='stale_web_content'; end if;
    if v_version is null then
      insert into private.sales_web_developments(development_id,status,slug,tagline,description,highlights,map_url,facilities,images,updated_by)
        values(p_target_id,p_status,v_slug,v_tagline,v_description,v_highlights,v_map,v_facilities,v_images,auth.uid()) returning version into v_version;
    else
      update private.sales_web_developments set status = p_status,slug = v_slug,tagline = v_tagline,description = v_description,highlights = v_highlights,
        map_url = v_map,facilities = v_facilities,images = v_images,version = version + 1,updated_by = auth.uid(),updated_at = now()
        where development_id = p_target_id returning version into v_version;
    end if;
  else
    raise exception using errcode='22023',message='invalid_web_content';
  end if;
  insert into private.sales_events(actor_id,action,detail) values(auth.uid(),'web_content.save',
    jsonb_build_object('kind',p_kind,'id',p_target_id,'status',p_status));
  return private.sales_remember('web_content.save',p_request_id,v_payload,jsonb_build_object('id',p_target_id,'version',v_version));
end $$;

create function public.sales_save_web_content(p_kind text,p_target_id uuid,p_expected_version bigint,p_status text,p_slug text,
  p_tagline text,p_description text,p_highlights text[],p_starting_price_cents text,p_map_url text,p_facilities text[],p_images jsonb,p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.sales_save_web_content(p_kind,p_target_id,p_expected_version,p_status,p_slug,p_tagline,p_description,p_highlights,
    p_starting_price_cents,p_map_url,p_facilities,p_images,p_request_id)
$$;

-- Drafts are read only by website.manage holders, through this RPC rather than sales_bootstrap, so sales pages do not carry them.
create function private.sales_web_contents() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.sales_require('website.manage');
  return jsonb_build_object(
    'house_models',(select coalesce(jsonb_agg(jsonb_build_object('target_id',w.house_model_id,'status',w.status,'tagline',w.tagline,
      'description',w.description,'highlights',to_jsonb(w.highlights),'starting_price_cents',w.starting_price_cents::text,
      'images',w.images,'version',w.version)),'[]') from private.sales_web_house_models w),
    'developments',(select coalesce(jsonb_agg(jsonb_build_object('target_id',w.development_id,'status',w.status,'slug',w.slug,
      'tagline',w.tagline,'description',w.description,'highlights',to_jsonb(w.highlights),'map_url',w.map_url,
      'facilities',to_jsonb(w.facilities),'images',w.images,'version',w.version)),'[]') from private.sales_web_developments w));
end $$;
create function public.sales_web_contents() returns jsonb
language sql security invoker set search_path = '' as $$ select private.sales_web_contents() $$;

revoke all on function private.sales_save_web_content(text,uuid,bigint,text,text,text,text,text[],text,text,text[],jsonb,uuid),
  public.sales_save_web_content(text,uuid,bigint,text,text,text,text,text[],text,text,text[],jsonb,uuid),
  private.sales_web_contents(), public.sales_web_contents() from public,anon,authenticated;
grant execute on function private.sales_save_web_content(text,uuid,bigint,text,text,text,text,text[],text,text,text[],jsonb,uuid),
  public.sales_save_web_content(text,uuid,bigint,text,text,text,text,text[],text,text,text[],jsonb,uuid),
  private.sales_web_contents(), public.sales_web_contents() to authenticated;

commit;

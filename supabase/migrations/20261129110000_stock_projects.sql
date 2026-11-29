-- BKP Stock MVP B3 (contract-stock-mvp-2026-11-29 §3): Projects without a Lead, plots, and the Stock project RPCs.
-- Latest bodies replaced here: walkin_open_project (20261105111307) and walkin_cancel_project (20261023140000); no signature changes.
-- Not applied to any remote project.
begin;

alter table public.projects
  add column origin text not null default 'lead' check (origin in ('lead', 'stock')),
  add column site_name text constraint projects_site_name_len check (length(btrim(site_name)) between 1 and 200),
  add column location text constraint projects_location_len check (length(location) <= 500),
  alter column lead_id drop not null,
  add constraint projects_origin_lead check ((origin = 'lead') = (lead_id is not null)),
  add constraint projects_stock_site_name check (origin <> 'stock' or site_name is not null);
-- projects_read stays Lead-based: a null lead_id never matches, so Stock-origin rows stay hidden from Lead and sales screens.

-- Private like the sales tables: no API role touches it, reads go through stock_project_options.
create table private.stock_project_plots (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  name text not null check (length(btrim(name)) between 1 and 100),
  is_active boolean not null default true,
  created_by uuid not null references public.staff(id),
  created_at timestamptz not null default now()
);
create unique index stock_project_plots_name_idx on private.stock_project_plots (project_id, lower(btrim(name)));
alter table private.stock_project_plots enable row level security;
revoke all on private.stock_project_plots from public, anon, authenticated;

create index if not exists sales_events_entity_id_idx on private.sales_events ((detail->>'entity_id'));

-- §3.3: a Stock-origin Project has a null lead_id, so `<>` was NULL-blind and a reused request id returned it.
create or replace function private.walkin_open_project(
  p_lead_id uuid, p_expected_version bigint, p_request_id uuid
) returns public.projects language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.walkin_lock_actor();
  v_lead public.leads;
  v_project public.projects;
  v_now timestamptz := clock_timestamp();
begin
  if p_request_id is null then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  select * into v_lead from public.leads where id = p_lead_id for update;
  if v_lead.id is null or (v_actor.role = 'sale' and v_lead.owner_id <> v_actor.id) then
    raise exception 'access_denied' using errcode = '42501';
  end if;
  select * into v_project from public.projects where created_by = v_actor.id and create_request_id = p_request_id;
  if v_project.id is not null then
    if v_project.lead_id is distinct from p_lead_id then
      raise exception 'request_conflict' using errcode = '22023';
    end if;
    return v_project;
  end if;
  if p_expected_version is null or v_lead.version <> p_expected_version then
    raise exception 'stale_lead' using errcode = 'PT409';
  end if;
  if v_lead.brand <> 'BAAN_KUNAPAP' or v_lead.closed_at is not null then
    raise exception 'invalid_lead_state' using errcode = '22023';
  end if;
  insert into public.projects (code, brand, lead_id, created_by, create_request_id, created_at)
  values (private.walkin_next_project_code('BKP'), v_lead.brand, p_lead_id, v_actor.id, p_request_id, v_now)
  returning * into v_project;
  update public.leads set version = version + 1, updated_at = v_now where id = p_lead_id;
  return v_project;
end
$$;

-- §3.4: a Stock-origin Project has no Lead to lock and is still Executive-only; the Lead-origin path is unchanged.
-- Its cancel also writes a stock.project.cancel event.
create or replace function private.walkin_cancel_project(
  p_project_id uuid, p_expected_version bigint, p_request_id uuid, p_reason text
) returns public.projects language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.walkin_lock_actor();
  v_lead_id uuid;
  v_origin text;
  v_project public.projects;
  v_reason text := nullif(btrim(p_reason), '');
  v_now timestamptz := clock_timestamp();
begin
  if v_actor.role <> 'executive' then
    raise exception 'access_denied' using errcode = '42501';
  end if;
  if p_request_id is null or v_reason is null or length(v_reason) > 500 then
    raise exception 'invalid_cancel_reason' using errcode = '22023';
  end if;
  select lead_id, origin into v_lead_id, v_origin from public.projects where id = p_project_id;
  if not found then
    raise exception 'access_denied' using errcode = '42501';
  end if;
  if v_origin = 'lead' then
    perform 1 from public.leads where id = v_lead_id for update;
  end if;
  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.status = 'cancelled' and v_project.cancel_request_id = p_request_id and v_project.cancelled_by = v_actor.id then
    if v_project.cancel_reason <> v_reason then
      raise exception 'request_conflict' using errcode = '22023';
    end if;
    return v_project;
  end if;
  if p_expected_version is null or v_project.version <> p_expected_version then
    raise exception 'stale_project' using errcode = 'PT409';
  end if;
  if v_project.status <> 'active' then
    raise exception 'invalid_project_state' using errcode = '22023';
  end if;
  update public.projects set status = 'cancelled', cancelled_at = v_now, cancelled_by = v_actor.id,
    cancel_request_id = p_request_id, cancel_reason = v_reason, version = version + 1
  where id = p_project_id returning * into v_project;
  if v_origin = 'lead' then
    update public.leads set version = version + 1, updated_at = v_now where id = v_lead_id;
  else
    -- Stock-origin cancel is audited like every Stock write (decided 2026-11-29); the Lead path is unchanged.
    insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.project.cancel',
      jsonb_build_object('entity', 'project', 'entity_id', p_project_id, 'code', v_project.code, 'reason', v_reason));
  end if;
  return v_project;
end
$$;

-- Stock RPC shape (contract §1): actor, lock, permission, replay, version, validate, write, audit, remember.
create function private.stock_register_project(p_site_name text, p_location text, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_site text := nullif(btrim(p_site_name), '');
  v_location text := nullif(btrim(p_location), '');
  v_payload jsonb := jsonb_build_object('site_name', p_site_name, 'location', p_location);
  v_project public.projects;
  v_result jsonb;
begin
  if not (private.sales_allowed('stock.project.maintain') and private.sales_allowed('stock.view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  v_result := private.sales_replay('stock.project.register', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if v_site is null or length(v_site) > 200 then raise exception using errcode = '22023', message = 'invalid_site_name'; end if;
  if length(v_location) > 500 then raise exception using errcode = '22023', message = 'invalid_location'; end if;
  -- The id was already used by walkin_open_project, which has no sales_requests row; refuse before the unique key would.
  if exists (select 1 from public.projects where created_by = v_actor.id and create_request_id = p_request_id) then
    raise exception using errcode = '22023', message = 'request_conflict';
  end if;
  insert into public.projects (code, brand, origin, site_name, location, created_by, create_request_id)
  values (private.walkin_next_project_code('BKP'), 'BAAN_KUNAPAP', 'stock', v_site, v_location, v_actor.id, p_request_id)
  returning * into v_project;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.project.register',
    jsonb_build_object('entity', 'project', 'entity_id', v_project.id, 'code', v_project.code, 'site_name', v_site, 'location', v_location));
  return private.sales_remember('stock.project.register', p_request_id, v_payload,
    jsonb_build_object('id', v_project.id, 'code', v_project.code, 'version', v_project.version));
end $$;

create function private.stock_update_project(p_project_id uuid, p_version bigint, p_site_name text, p_location text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_project public.projects;
  v_site text := nullif(btrim(p_site_name), '');
  v_location text := nullif(btrim(p_location), '');
  v_payload jsonb := jsonb_build_object('project', p_project_id, 'version', p_version, 'site_name', p_site_name, 'location', p_location);
  v_result jsonb;
begin
  select * into v_project from public.projects where id = p_project_id for update;
  if not (private.sales_allowed('stock.project.maintain') and private.sales_allowed('stock.view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  if v_project.id is null then raise exception using errcode = '42501', message = 'project_unavailable'; end if;
  v_result := private.sales_replay('stock.project.update', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if p_version is distinct from v_project.version then raise exception using errcode = 'PT409', message = 'stale_project'; end if;
  -- A cancelled Project is read-only (decided 2026-11-29).
  if v_project.status = 'cancelled' then raise exception using errcode = '22023', message = 'project_cancelled'; end if;
  -- A Lead-origin Project may have no site name; a Stock-origin one always needs it.
  if length(v_site) > 200 or (v_site is null and v_project.origin = 'stock') then
    raise exception using errcode = '22023', message = 'invalid_site_name';
  end if;
  if length(v_location) > 500 then raise exception using errcode = '22023', message = 'invalid_location'; end if;
  update public.projects set site_name = v_site, location = v_location, version = version + 1
  where id = p_project_id returning * into v_project;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.project.update',
    jsonb_build_object('entity', 'project', 'entity_id', p_project_id, 'site_name', v_site, 'location', v_location));
  return private.sales_remember('stock.project.update', p_request_id, v_payload,
    jsonb_build_object('id', v_project.id, 'version', v_project.version));
end $$;

create function private.stock_save_plot(p_project_id uuid, p_plot_id uuid, p_name text, p_is_active boolean, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_project public.projects;
  v_plot private.stock_project_plots;
  v_name text := btrim(p_name);
  v_payload jsonb := jsonb_build_object('project', p_project_id, 'plot', p_plot_id, 'name', p_name, 'is_active', p_is_active);
  v_result jsonb;
begin
  -- Lock order §1a: the Project first (share, because a plot is posted into it), then the plot row.
  select * into v_project from public.projects where id = p_project_id for share;
  if not (private.sales_allowed('stock.project.maintain') and private.sales_allowed('stock.view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  if v_project.id is null then raise exception using errcode = '42501', message = 'project_unavailable'; end if;
  if p_plot_id is not null then
    select * into v_plot from private.stock_project_plots where id = p_plot_id and project_id = p_project_id for update;
    if not found then raise exception using errcode = '42501', message = 'plot_unavailable'; end if;
  end if;
  v_result := private.sales_replay('stock.plot.save', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if v_project.status = 'cancelled' then raise exception using errcode = '22023', message = 'project_cancelled'; end if;
  if v_name is null or length(v_name) not between 1 and 100 or p_is_active is null then
    raise exception using errcode = '22023', message = 'invalid_plot';
  end if;
  begin
    if p_plot_id is null then
      insert into private.stock_project_plots (project_id, name, is_active, created_by)
      values (p_project_id, v_name, p_is_active, v_actor.id) returning * into v_plot;
    else
      update private.stock_project_plots set name = v_name, is_active = p_is_active
      where id = p_plot_id returning * into v_plot;
    end if;
  exception when unique_violation then
    raise exception using errcode = '23505', message = 'duplicate_plot_name';
  end;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.plot.save',
    jsonb_build_object('entity', 'plot', 'entity_id', v_plot.id, 'project_id', p_project_id, 'name', v_name, 'is_active', p_is_active));
  return private.sales_remember('stock.plot.save', p_request_id, v_payload,
    jsonb_build_object('id', v_plot.id, 'project_id', p_project_id));
end $$;

-- Operational identity only: never lead_id, customer or survey fields. shortcut: no paging, the BKP project list is small; page it when a picker lags.
create function private.stock_project_options(p_search text default null, p_include_cancelled boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_search text := nullif(lower(btrim(p_search)), '');
  v_result jsonb;
begin
  if not private.sales_allowed('stock.view') then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  if coalesce(p_include_cancelled, false) and v_actor.role <> 'executive' then
    raise exception using errcode = '42501', message = 'executive_required';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'code', p.code, 'site_name', p.site_name, 'location', p.location, 'status', p.status,
      'origin', p.origin, 'version', p.version,
      -- Every plot with its flag (decided 2026-11-29): the Project page reactivates; bill and issue pickers keep active ones.
      'plots', coalesce((select jsonb_agg(jsonb_build_object('id', pl.id, 'name', pl.name, 'is_active', pl.is_active)
          order by pl.is_active desc, lower(pl.name), pl.id)
        from private.stock_project_plots pl where pl.project_id = p.id), '[]'::jsonb)
    ) order by p.created_at desc, p.id), '[]'::jsonb) into v_result
  from public.projects p
  where (p.status = 'active' or coalesce(p_include_cancelled, false))
    and (v_search is null or position(v_search in lower(p.code)) > 0 or position(v_search in lower(coalesce(p.site_name, ''))) > 0);
  return v_result;
end $$;

create function public.stock_register_project(p_site_name text, p_location text, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_register_project(p_site_name, p_location, p_request_id) $$;
create function public.stock_update_project(p_project_id uuid, p_version bigint, p_site_name text, p_location text, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_update_project(p_project_id, p_version, p_site_name, p_location, p_request_id) $$;
create function public.stock_save_plot(p_project_id uuid, p_plot_id uuid, p_name text, p_is_active boolean, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_save_plot(p_project_id, p_plot_id, p_name, p_is_active, p_request_id) $$;
create function public.stock_project_options(p_search text default null, p_include_cancelled boolean default false)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_project_options(p_search, p_include_cancelled) $$;

revoke all on function
  private.stock_register_project(text, text, uuid), public.stock_register_project(text, text, uuid),
  private.stock_update_project(uuid, bigint, text, text, uuid), public.stock_update_project(uuid, bigint, text, text, uuid),
  private.stock_save_plot(uuid, uuid, text, boolean, uuid), public.stock_save_plot(uuid, uuid, text, boolean, uuid),
  private.stock_project_options(text, boolean), public.stock_project_options(text, boolean)
  from public, anon, authenticated;
grant execute on function
  private.stock_register_project(text, text, uuid), public.stock_register_project(text, text, uuid),
  private.stock_update_project(uuid, bigint, text, text, uuid), public.stock_update_project(uuid, bigint, text, text, uuid),
  private.stock_save_plot(uuid, uuid, text, boolean, uuid), public.stock_save_plot(uuid, uuid, text, boolean, uuid),
  private.stock_project_options(text, boolean), public.stock_project_options(text, boolean)
  to authenticated;

commit;

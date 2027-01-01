-- Disposable local PostgreSQL after all migrations. Read only: it asks the database who may do what, for every table and function at once.
-- Most functions also refuse a visitor themselves, so calling one as anon and being refused does not show that the grant is right.
\set ON_ERROR_STOP on
do $$
declare
  -- All that a visitor without a login may run: the public websites. Add to this list on purpose only.
  v_website constant regprocedure[] := array['public.web_house_models(text)', 'public.web_house_model(text,text)', 'public.web_developments()',
    'public.web_development(text)', 'public.web_submit_enquiry(text,text,text,text,text,text,text,text,text,uuid)', 'public.web_privacy_notice_current(text)'];
  v_ours constant regnamespace[] := array['public', 'private'];
  v_found text;
begin
  select string_agg(p.oid::regprocedure::text, ', ') into v_found from pg_proc p
    where p.pronamespace = any (v_ours) and has_function_privilege('anon', p.oid, 'EXECUTE') <> (p.oid = any (v_website));
  if v_found is not null then raise exception 'anon must run the website functions and nothing else: %', v_found; end if;

  select string_agg(p.oid::regprocedure::text, ', ') into v_found from pg_proc p
    where p.pronamespace = any (v_ours) and p.prosecdef and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%');
  if v_found is not null then raise exception 'A security definer function must pin its search path: %', v_found; end if;

  select string_agg(c.oid::regclass::text, ', ') into v_found from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity;
  if v_found is not null then raise exception 'Row level security is off: %', v_found; end if;

  select string_agg(c.oid::regclass::text, ', ') into v_found from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm') and not coalesce(c.reloptions && array['security_invoker=true', 'security_invoker=on'], false);
  if v_found is not null then raise exception 'A public view must use the rights of its caller: %', v_found; end if;

  -- Column by column too. Signed-in people read the public tables through their policies; every write goes through a function.
  select string_agg(r.name || ' ' || c.oid::regclass, ', ') into v_found from pg_class c cross join (values ('anon'), ('authenticated')) r(name)
    where c.relnamespace = any (v_ours) and c.relkind in ('r', 'p', 'v', 'm')
      and (has_any_column_privilege(r.name, c.oid, 'INSERT, UPDATE, REFERENCES') or has_table_privilege(r.name, c.oid, 'DELETE, TRUNCATE, TRIGGER')
        or ((r.name = 'anon' or c.relnamespace = 'private'::regnamespace) and has_any_column_privilege(r.name, c.oid, 'SELECT')));
  if v_found is not null then raise exception 'Too much access to a table: %', v_found; end if;

  if has_schema_privilege('anon', 'private', 'USAGE, CREATE') or has_schema_privilege('authenticated', 'private', 'CREATE')
    or has_schema_privilege('anon', 'public', 'CREATE') or has_schema_privilege('authenticated', 'public', 'CREATE') then
    raise exception 'Too much access to a schema';
  end if;
end $$;
select 'PASS: what anon and authenticated may reach, row level security, search paths' as result;

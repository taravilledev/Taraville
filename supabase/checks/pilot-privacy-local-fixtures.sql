-- Disposable local PostgreSQL fixture only; never apply to Supabase/production.
-- Staff for lead-stage-project-http, pilot-conflict-http and pilot-live-http. No real staff or customer data.
insert into auth.users(id) values
  ('40000000-0000-4000-a000-000000000001'),
  ('40000000-0000-4000-a000-000000000002'),
  ('40000000-0000-4000-a000-000000000003'),
  ('40000000-0000-4000-a000-000000000004')
  on conflict (id) do nothing;
insert into public.staff(id, full_name, role, is_active) values
  ('40000000-0000-4000-a000-000000000001', 'Synthetic Privacy Sale', 'sale', true),
  ('40000000-0000-4000-a000-000000000002', 'Synthetic Privacy Executive', 'executive', true),
  ('40000000-0000-4000-a000-000000000003', 'Synthetic Privacy Sale Two', 'sale', true),
  ('40000000-0000-4000-a000-000000000004', 'Synthetic Privacy Inactive', 'sale', false)
  on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;

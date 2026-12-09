-- ADR 0083 / #131 phase 2: the public site reads the current web privacy notice from the database.
-- Adds private.web_privacy_notice_current_version() (the one place that says which stored version is current) and
-- public.web_privacy_notice_current(p_brand), executable by anon and authenticated. The notice page and the form both read the text
-- and version from it, so the stored snapshot, its hash and what the visitor saw cannot drift apart.
-- When the owner approves the real text: add the new version to private.web_privacy_notice and change the constant below.
-- Not applied to any remote project.
-- Rollback: drop function public.web_privacy_notice_current(text), private.web_privacy_notice_current_version();
begin;

create function private.web_privacy_notice_current_version() returns text
language sql immutable set search_path = '' as $$ select 'web-draft-2026-12-09.1'::text $$;
revoke all on function private.web_privacy_notice_current_version() from public, anon, authenticated;

-- The current web notice snapshot (version, company, address, contact, sections, choices). Only BAAN_KUNAPAP has a site form.
create function public.web_privacy_notice_current(p_brand text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_brand is distinct from 'BAAN_KUNAPAP' then
    raise exception 'invalid_brand' using errcode = '22023';
  end if;
  return private.web_privacy_notice(p_brand, private.web_privacy_notice_current_version());
end
$$;
revoke all on function public.web_privacy_notice_current(text) from public;
grant execute on function public.web_privacy_notice_current(text) to anon, authenticated;

commit;

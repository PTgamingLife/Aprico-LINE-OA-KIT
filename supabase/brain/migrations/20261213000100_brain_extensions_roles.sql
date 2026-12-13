-- Agents Brain design (pcqdwmxlsvfsaofmzcrx): extensions, schemas and the pico_app role.
-- pico_app is the only role Edge Functions use for per-user 皮可 data. It cannot log in and has
-- no BYPASSRLS; PostgREST switches to it from a short-lived JWT ({role:'pico_app', line_user_id}).

create extension if not exists pgcrypto with schema extensions;
create extension if not exists vector with schema extensions;
create extension if not exists pgroonga with schema extensions;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create schema if not exists line_oa_kit_internal;
revoke all on schema line_oa_kit_internal from public, anon, authenticated, service_role;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'pico_app') then
    create role pico_app nologin noinherit nobypassrls;
  end if;
end $$;
grant pico_app to authenticator;
grant pico_app to postgres; -- lets the isolation test (run as postgres) switch into pico_app
grant usage on schema public, extensions to pico_app;

-- The caller's LINE user id, taken only from the verified JWT. Null when absent → every policy fails.
create or replace function public.pico_me()
returns text language sql stable set search_path = '' as $$
  select nullif(coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'line_user_id', '');
$$;
revoke all on function public.pico_me() from public, anon, authenticated;
grant execute on function public.pico_me() to pico_app, service_role;

-- Lock the database to this app only (runs last; keep it the last migration of a release).
--
-- Supabase publishes every table in the public schema through its Data API to anyone who has the
-- public (anon) key. This app never uses that API: it reads and writes only from its own server
-- (DATABASE_URL, as the table owner). So nobody else gets in:
--   • row level security is ON for every table, with no policies → the API sees no rows;
--   • the API roles (anon, authenticated) have no rights on tables, sequences or functions,
--     now and for tables made later.
-- The table owner (the app's own connection) is not limited by this.
-- Safe on plain Postgres and on PGlite (local dev): steps for roles that do not exist are skipped.

do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;

  if exists (select 1 from pg_roles where rolname = 'anon') and exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on all tables in schema public from anon, authenticated;
    revoke all on all sequences in schema public from anon, authenticated;
    revoke all on all functions in schema public from anon, authenticated;
    alter default privileges in schema public revoke all on tables from anon, authenticated;
    alter default privileges in schema public revoke all on sequences from anon, authenticated;
    alter default privileges in schema public revoke all on functions from anon, authenticated;
  end if;
end $$;

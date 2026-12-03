-- Signal: roles and helper functions.
--
-- On Supabase the `anon`, `authenticated` and `service_role` roles already
-- exist. For plain local Postgres (dev + CI) we create them so that the same
-- row-level-security policies can be exercised everywhere.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end
$$;

-- Allow the connecting (migration/application) role to assume the API roles.
do $$
begin
  execute format('grant anon, authenticated, service_role to %I', current_user);
exception when others then
  -- Supabase already manages these memberships.
  null;
end
$$;

create schema if not exists app;
grant usage on schema app to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

-- The current user id, read from the JWT claims exactly like Supabase's
-- auth.uid(). The application sets `request.jwt.claims` with set_config()
-- inside a transaction when running user-scoped queries.
create or replace function app.uid() returns uuid
language sql stable
as $$
  select nullif(
    coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    ),
    ''
  )::uuid
$$;

create or replace function app.touch_updated_at() returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end
$$;

create or replace function app.prevent_mutation() returns trigger
language plpgsql
as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = 'P0001';
end
$$;

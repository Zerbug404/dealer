-- M0 ticket 3: users, businesses and memberships with row-level security.
-- Rules: docs/rules/tenancy.md. The app connects as `dealer_app`, which has no
-- BYPASSRLS and owns no tables, so every policy below applies to it.

create extension if not exists pgcrypto;

-- Role -----------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'dealer_app') then
    create role dealer_app nologin nobypassrls;
  end if;
end
$$;

create schema if not exists app;
grant usage on schema app to dealer_app;
grant usage on schema public to dealer_app;

-- Settings written per transaction by withBusiness(). Unset or empty settings
-- return null, which matches no rows.
create or replace function app.setting_business_id() returns uuid
  language sql stable
  as $$ select nullif(current_setting('app.business_id', true), '')::uuid $$;

create or replace function app.current_user_id() returns uuid
  language sql stable
  as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

grant execute on function app.setting_business_id() to dealer_app;
grant execute on function app.current_user_id() to dealer_app;

create or replace function app.touch_updated_at() returns trigger
  language plpgsql
  as $$ begin new.updated_at = now(); return new; end $$;

-- users ----------------------------------------------------------------------
-- One row per person; id matches the Supabase Auth user id.

create table users (
  id uuid primary key,
  email text not null unique,
  name text not null default '',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- businesses -----------------------------------------------------------------

create table businesses (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' and slug not like '%--%'),
  name text not null check (length(trim(name)) between 1 and 120),
  legal_name text,
  business_type text not null
    check (business_type in ('importer', 'wholesaler', 'distributor', 'manufacturer', 'retailer', 'other')),
  city text not null default '',
  address text,
  whatsapp text not null default '',
  description text,
  logo_path text,
  currency char(3) not null default 'LKR',
  time_zone text not null default 'Asia/Colombo',
  status text not null default 'active' check (status in ('active', 'suspended')),
  next_order_no bigint not null default 1,
  next_bill_no bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- memberships ----------------------------------------------------------------

create table memberships (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  user_id uuid not null references users (id) on delete cascade,
  role text not null check (role in ('owner', 'staff')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, user_id)
);

create index memberships_business_id_idx on memberships (business_id, role);
create index memberships_user_id_idx on memberships (user_id);

-- The business in the settings, but only when the user in the settings is a
-- member of it. Every policy uses this, so a forged app.business_id alone shows
-- nothing. It is security definer (runs as the migration owner, which is not
-- subject to RLS) so that the memberships policy can use it without recursion.
-- It takes no arguments, so it cannot be used to probe other memberships.
create or replace function app.current_business_id() returns uuid
  language sql stable security definer
  set search_path = ''
  as $$
    select m.business_id from public.memberships m
    where m.business_id = app.setting_business_id() and m.user_id = app.current_user_id()
  $$;

revoke execute on function app.current_business_id() from public;

-- The function must run as a role that is not subject to row-level security
-- (superuser or BYPASSRLS; on Supabase, `postgres`). Otherwise the memberships
-- policy would call it recursively and every query would fail. Stop here instead.
do $$
begin
  if not exists (
    select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid = 'app.current_business_id()'::regprocedure and (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
  end if;
end
$$;

grant execute on function app.current_business_id() to dealer_app;

create trigger users_updated_at before update on users
  for each row execute function app.touch_updated_at();
create trigger businesses_updated_at before update on businesses
  for each row execute function app.touch_updated_at();
create trigger memberships_updated_at before update on memberships
  for each row execute function app.touch_updated_at();

-- Row-level security ---------------------------------------------------------

alter table users enable row level security;
alter table users force row level security;
alter table businesses enable row level security;
alter table businesses force row level security;
alter table memberships enable row level security;
alter table memberships force row level security;

-- A person sees and edits only their own user row. Team member names are read
-- through memberships in ticket 8.
create policy users_self on users
  for all to dealer_app
  using (id = app.current_user_id())
  with check (id = app.current_user_id());

-- The current business only. Creating a business happens through a dedicated
-- function in ticket 5, so the app cannot insert or delete businesses here.
create policy businesses_current_select on businesses
  for select to dealer_app
  using (id = (select app.current_business_id()));
create policy businesses_current_update on businesses
  for update to dealer_app
  using (id = (select app.current_business_id()))
  with check (id = (select app.current_business_id()));

-- The app can only read memberships; adding, changing and removing members goes
-- through owner-checked functions in ticket 8.
create policy memberships_current_select on memberships
  for select to dealer_app
  using (business_id = (select app.current_business_id()));

-- Users edit their name and picture only. Email and id come from Supabase Auth.
grant select on users to dealer_app;
grant update (name, avatar_url) on users to dealer_app;
grant select on memberships to dealer_app;

-- Counters, status and slug are changed only by dedicated functions later.
grant select on businesses to dealer_app;
grant update (name, legal_name, business_type, city, address, whatsapp, description, logo_path)
  on businesses to dealer_app;

-- On Supabase, the API roles get default grants on new public tables. DEALER does
-- not use the Supabase data API for these tables, so take those grants away.
do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on users, businesses, memberships from %I', api_role);
    end if;
  end loop;
end
$$;

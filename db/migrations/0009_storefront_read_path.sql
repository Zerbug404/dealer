-- M2 ticket 1: the storefront read path (docs/specs/M2-storefront.md,
-- docs/decisions/0009-storefront-read-path.md). Guests read store data through a
-- second, read-only context, app.store_id, set only by withStore(). Store policies
-- are select-only and show the store's business row, its categories, its active
-- products and their variants, and only while the business is active.

-- Store context -----------------------------------------------------------------

create or replace function app.setting_store_id() returns uuid
  language sql stable
  set search_path = ''
  as $$ select nullif(current_setting('app.store_id', true), '')::uuid $$;

-- The store in the settings, only while that business is active, and never in a
-- workspace transaction (one with a business or user set), so the two contexts can
-- never be combined. Security definer so it can read businesses without policies;
-- no arguments, so it probes nothing.
create or replace function app.current_store_id() returns uuid
  language sql stable security definer
  set search_path = ''
  as $$
    select b.id from public.businesses b
    where b.id = app.setting_store_id() and b.status = 'active'
      and app.setting_business_id() is null and app.current_user_id() is null
  $$;

-- The id of the active store at a store address, or null. withStore() calls this
-- before it sets app.store_id. It returns nothing for suspended stores, so their
-- pages show the neutral "not available" page.
create or replace function app.store_id_for_slug(store_slug text) returns uuid
  language sql stable security definer
  set search_path = ''
  as $$
    select b.id from public.businesses b
    where b.slug = lower(store_slug) and b.status = 'active'
  $$;


-- New columns ---------------------------------------------------------------------

-- Storefront, checkout and billing options. Read through a Zod schema with
-- defaults in src/modules/accounts/settings.ts, so older rows never break.
alter table businesses
  add column settings jsonb not null default '{}'
    check (jsonb_typeof(settings) = 'object' and length(settings::text) <= 20000);
grant update (settings) on businesses to dealer_app;

-- Products the business shows in the Featured section of its store home.
alter table products add column featured boolean not null default false;
grant update (featured) on products to dealer_app;
create index products_store_idx on products (business_id, status, created_at desc);

-- The public profile of the current store: only what a store page shows, and only
-- the storefront part of the settings. Guests never read the businesses row itself,
-- so counters, the legal name and private settings stay private.
create or replace function app.store_profile() returns table (
  id uuid, slug text, name text, business_type text, city text, address text,
  whatsapp text, description text, logo_path text, currency char(3), time_zone text,
  storefront jsonb
)
  language sql stable security definer
  set search_path = ''
  as $$
    select b.id, b.slug, b.name, b.business_type, b.city, b.address, b.whatsapp,
      b.description, b.logo_path, b.currency, b.time_zone,
      coalesce(b.settings -> 'storefront', '{}'::jsonb)
    from public.businesses b
    where b.id = app.current_store_id()
  $$;

-- Store policies -------------------------------------------------------------------
-- No policy on businesses: store pages read app.store_profile() instead.

-- Only categories with at least one active product.
create policy categories_store_select on categories for select to dealer_app
  using (
    business_id = (select app.current_store_id())
    and exists (
      select 1 from products p
      where p.business_id = categories.business_id
        and p.category_id = categories.id
        and p.status = 'active'
    )
  );

create policy products_store_select on products for select to dealer_app
  using (business_id = (select app.current_store_id()) and status = 'active');

create policy product_variants_store_select on product_variants for select to dealer_app
  using (
    business_id = (select app.current_store_id())
    and exists (
      select 1 from products p
      where p.business_id = product_variants.business_id
        and p.id = product_variants.product_id
        and p.status = 'active'
    )
  );

-- analytics_events ------------------------------------------------------------------
-- Anonymous storefront events (docs/rules/money.md, personal data): no names, phone
-- numbers, IP addresses or user agents. Written by the store path, read by members
-- (the Analytics page in M5). Never updated or deleted by the app.

create table analytics_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  session_id uuid not null,
  kind text not null check (kind in ('visit', 'product_view')),
  product_id uuid,
  occurred_at timestamptz not null default now(),
  -- A view keeps its row when the product is deleted later (product_id set null).
  check (kind = 'product_view' or product_id is null),
  foreign key (business_id, product_id) references products (business_id, id)
    on delete set null (product_id)
);

create index analytics_events_business_time_idx on analytics_events (business_id, occurred_at);

alter table analytics_events enable row level security;
alter table analytics_events force row level security;

do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on analytics_events from %I', api_role);
    end if;
  end loop;
end
$$;

-- Members read their own events (the Analytics page in M5). Nobody inserts directly:
-- app.record_store_event() is the only way in.
create policy analytics_events_current_select on analytics_events for select to dealer_app
  using (business_id = (select app.current_business_id()));

grant select on analytics_events to dealer_app;

-- Records one event for the current store. The database picks the id and the time;
-- a product view must name an active product of this store. Returns false, without
-- an error, when the store or product does not qualify.
create or replace function app.record_store_event(
  event_session uuid, event_kind text, event_product uuid
) returns boolean
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  declare
    store uuid := app.current_store_id();
  begin
    if store is null or event_session is null or event_kind not in ('visit', 'product_view') then
      return false;
    end if;
    if (event_kind = 'product_view') <> (event_product is not null) then
      return false;
    end if;
    if event_product is not null and not exists (
      select 1 from public.products p
      where p.business_id = store and p.id = event_product and p.status = 'active'
    ) then
      return false;
    end if;
    insert into public.analytics_events (business_id, session_id, kind, product_id)
      values (store, event_session, event_kind, event_product);
    return true;
  end
  $$;

-- Execute rights: the app role only. The API roles never reach the app schema.
do $$
declare
  fn text;
  api_role text;
begin
  foreach fn in array array[
    'app.setting_store_id()', 'app.current_store_id()', 'app.store_id_for_slug(text)',
    'app.store_profile()', 'app.record_store_event(uuid, text, uuid)'
  ] loop
    execute format('revoke execute on function %s from public', fn);
    foreach api_role in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = api_role) then
        execute format('revoke execute on function %s from %I', fn, api_role);
      end if;
    end loop;
    execute format('grant execute on function %s to dealer_app', fn);
  end loop;
end
$$;

-- The definer functions must run as a role that is not subject to row-level
-- security (as in 0001), or the policies that call them would recurse.
do $$
begin
  if exists (
    select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid in (
      'app.current_store_id()'::regprocedure, 'app.store_id_for_slug(text)'::regprocedure,
      'app.store_profile()'::regprocedure, 'app.record_store_event(uuid, text, uuid)'::regprocedure
    ) and not (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
  end if;
end
$$;


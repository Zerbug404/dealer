-- M0 ticket 5: creating a business, with its owner and its Retail price list.

-- WhatsApp numbers are stored in international form (+94771234567).
alter table businesses
  add constraint businesses_whatsapp_format
  check (whatsapp = '' or whatsapp ~ '^\+[1-9][0-9]{7,14}$');

-- price_lists (pricing module) ------------------------------------------------
-- Every business has exactly one Retail list. Other lists arrive with pricing.

create table price_lists (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  label text not null check (length(trim(label)) between 1 and 60),
  is_retail boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index price_lists_business_id_idx on price_lists (business_id);
create unique index price_lists_one_retail_idx on price_lists (business_id) where is_retail;
create unique index price_lists_name_idx on price_lists (business_id, lower(name));

create trigger price_lists_updated_at before update on price_lists
  for each row execute function app.touch_updated_at();

alter table price_lists enable row level security;
alter table price_lists force row level security;

create policy price_lists_current_select on price_lists
  for select to dealer_app
  using (business_id = (select app.current_business_id()));
-- In M0 the only list is Retail, created with the business by app.create_business,
-- so the app can only read lists. Creating and editing lists (owner only) comes with pricing.
grant select on price_lists to dealer_app;

do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on price_lists from %I', api_role);
    end if;
  end loop;
end
$$;

-- Reserved store addresses ------------------------------------------------------
-- Same list as src/lib/reserved-slugs.ts (a test keeps them equal). Addresses that
-- start with "dealer" are refused too, so no store can pass for DEALER itself.

create table app.reserved_slugs (slug text primary key);
insert into app.reserved_slugs (slug) values
  ('w'), ('s'), ('o'), ('admin'), ('api'), ('auth'), ('sign-in'), ('sign-out'), ('sign-up'),
  ('dev'), ('terms'), ('privacy'), ('icon'), ('apple-icon'), ('opengraph-image'),
  ('twitter-image'), ('sitemap'), ('robots'), ('manifest'), ('about'), ('account'), ('app'),
  ('assets'), ('billing'), ('blog'), ('careers'), ('checkout'), ('contact'), ('dashboard'),
  ('docs'), ('download'), ('help'), ('home'), ('images'), ('invite'), ('legal'), ('login'),
  ('logout'), ('mail'), ('new'), ('orders'), ('pricing'), ('public'), ('register'),
  ('security'), ('settings'), ('signin'), ('signup'), ('static'), ('status'), ('store'),
  ('stores'), ('support'), ('www'), ('official'), ('staff'), ('team');

create or replace function app.is_reserved_slug(p_slug text) returns boolean
  language sql stable
  set search_path = ''
  as $$
    select p_slug like 'dealer%' or exists (select 1 from app.reserved_slugs r where r.slug = p_slug)
  $$;

-- Creating a business ----------------------------------------------------------
-- The app cannot insert businesses, memberships or price lists itself. This
-- function creates the business, makes the user in app.user_id its owner and
-- creates its Retail price list, all in one call, so no business can exist
-- without an owner or a Retail list. It is the one place where accounts writes a
-- pricing table (see docs/decisions/0006-creating-a-business.md). Input is
-- validated in src/modules/accounts/rules.ts first; the checks here and the table
-- constraints are the last line of defence. A person can own at most 10
-- businesses, which limits store address squatting.
--
-- Error codes: 42501 no signed-in user, DL001 business limit, DL002 reserved
-- address, DL003 invalid WhatsApp number, 23505 address taken.
create or replace function app.create_business(
  p_slug text, p_name text, p_business_type text, p_city text, p_whatsapp text
) returns uuid
  language plpgsql security definer
  set search_path = ''
  as $$
  declare
    v_user uuid := app.current_user_id();
    v_business uuid;
  begin
    -- Lock the user row so that two requests at once cannot pass the limit.
    perform 1 from public.users where id = v_user for update;
    if v_user is null or not found then
      raise exception 'no_user' using errcode = '42501';
    end if;
    if (select count(*) from public.memberships where user_id = v_user and role = 'owner') >= 10 then
      raise exception 'business_limit' using errcode = 'DL001';
    end if;
    if app.is_reserved_slug(p_slug) then
      raise exception 'slug_reserved' using errcode = 'DL002';
    end if;
    if p_whatsapp is null or p_whatsapp !~ '^\+[1-9][0-9]{7,14}$' then
      raise exception 'invalid_whatsapp' using errcode = 'DL003';
    end if;

    insert into public.businesses (slug, name, business_type, city, whatsapp)
    values (p_slug, trim(p_name), p_business_type, trim(p_city), p_whatsapp)
    returning id into v_business;
    insert into public.memberships (business_id, user_id, role)
    values (v_business, v_user, 'owner');
    insert into public.price_lists (business_id, name, label, is_retail)
    values (v_business, 'Retail', 'Retail', true);
    return v_business;
  end
  $$;

-- Store addresses are public (they are URLs), so anyone signed in may check one.
create or replace function app.slug_available(p_slug text) returns boolean
  language sql stable security definer
  set search_path = ''
  as $$ select not exists (select 1 from public.businesses where slug = p_slug) $$;

revoke all on app.reserved_slugs from public;
revoke execute on function app.is_reserved_slug(text) from public;
revoke execute on function app.create_business(text, text, text, text, text) from public;
revoke execute on function app.slug_available(text) from public;
grant execute on function app.create_business(text, text, text, text, text) to dealer_app;
grant execute on function app.slug_available(text) to dealer_app;

-- M3 ticket 1, part 1: price lists that owners manage, and entered prices.
-- Trade access and its definer functions follow in the next migration.

-- price_lists -----------------------------------------------------------------
-- Retail stays as app.create_business made it: never renamed, changed or deleted.
-- Other lists have a buyer-facing label, an optional "Retail crossed out", and a
-- default rule: entered prices only (percent_off_bp null) or a percentage off
-- Retail in basis points (2,000 = 20 %).

alter table price_lists
  add column show_retail_strike boolean not null default false,
  add column percent_off_bp integer check (percent_off_bp between 1 and 9999),
  add constraint price_lists_retail_has_no_rule check (
    not is_retail or (percent_off_bp is null and not show_retail_strike)
  ),
  add constraint price_lists_business_id_id_key unique (business_id, id);

-- Owner-only changes (docs/glossary.md) use app.is_current_owner() from 0006.
create policy price_lists_owner_insert on price_lists
  for insert to dealer_app
  with check (
    business_id = (select app.current_business_id())
    and not is_retail
    and (select app.is_current_owner())
  );

create policy price_lists_owner_update on price_lists
  for update to dealer_app
  using (
    business_id = (select app.current_business_id())
    and not is_retail
    and (select app.is_current_owner())
  )
  with check (business_id = (select app.current_business_id()) and not is_retail);

create policy price_lists_owner_delete on price_lists
  for delete to dealer_app
  using (
    business_id = (select app.current_business_id())
    and not is_retail
    and (select app.is_current_owner())
  );

-- Inserts keep the table grant because Drizzle names every column in an insert;
-- the policy pins business_id and refuses a second Retail.
grant insert, delete on price_lists to dealer_app;
grant update (name, label, show_retail_strike, percent_off_bp) on price_lists to dealer_app;

-- prices ----------------------------------------------------------------------
-- An entered price for one variant in one list. A variant with no row in a list
-- gets the list's rule (src/modules/pricing/rules.ts). Owners and staff both edit
-- prices, as product work.

create table prices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  price_list_id uuid not null,
  variant_id uuid not null,
  price bigint not null check (price between 0 and 100000000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (price_list_id, variant_id),
  -- The list and the variant always belong to the row's own business.
  foreign key (business_id, price_list_id) references price_lists (business_id, id)
    on delete cascade,
  foreign key (business_id, variant_id) references product_variants (business_id, id)
    on delete cascade
);

create index prices_business_variant_idx on prices (business_id, variant_id);

create trigger prices_updated_at before update on prices
  for each row execute function app.touch_updated_at();

alter table prices enable row level security;
alter table prices force row level security;

create policy prices_current_select on prices
  for select to dealer_app
  using (business_id = (select app.current_business_id()));

-- Retail is each variant's retail_price, so Retail never has entered prices.
create policy prices_current_insert on prices
  for insert to dealer_app
  with check (
    business_id = (select app.current_business_id())
    and not exists (
      select 1 from price_lists l where l.id = prices.price_list_id and l.is_retail
    )
  );

-- The same rule for every role, background jobs and admin code included.
create or replace function app.refuse_retail_prices() returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if exists (select 1 from public.price_lists l where l.id = new.price_list_id and l.is_retail) then
    raise exception 'Retail has no entered prices' using errcode = 'check_violation';
  end if;
  return new;
end
$$;

create trigger prices_not_retail before insert on prices
  for each row execute function app.refuse_retail_prices();

create policy prices_current_update on prices
  for update to dealer_app
  using (business_id = (select app.current_business_id()))
  with check (business_id = (select app.current_business_id()));

create policy prices_current_delete on prices
  for delete to dealer_app
  using (business_id = (select app.current_business_id()));

grant select, insert, delete on prices to dealer_app;
grant update (price) on prices to dealer_app;

do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on prices from %I', api_role);
    end if;
  end loop;
end
$$;

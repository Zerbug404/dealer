-- M1 ticket 1: the catalog (docs/specs/M1-products.md). Products have one or more
-- variants; prices, stock and SKUs live on variants so that price lists (M3) and
-- order lines (M4) can point at them. Money is bigint cents.
--
-- Rows that point at another catalog row use composite foreign keys that include
-- business_id, so a product can never point at another business's category and a
-- variant can never belong to another business's product.

-- categories -------------------------------------------------------------------

create table categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 80),
  -- {business_id}/categories/{uuid}.webp in the product-images bucket; the path
  -- must sit in this business's folder (like businesses.logo_path).
  image_path text check (
    image_path is null
    or image_path ~ ('^' || business_id::text || '/categories/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$')
  ),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);

create unique index categories_name_idx on categories (business_id, lower(name));
create unique index categories_slug_idx on categories (business_id, slug);

-- products ---------------------------------------------------------------------

create table products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  category_id uuid,
  name text not null check (length(trim(name)) between 1 and 200),
  description text not null default '' check (length(description) <= 5000),
  brand text not null default '' check (length(brand) <= 80),
  tag text not null default '' check (length(tag) <= 40),
  unit text not null default 'piece' check (length(trim(unit)) between 1 and 20),
  pack_size integer not null default 1 check (pack_size between 1 and 100000),
  min_order_qty integer not null default 1 check (min_order_qty between 1 and 100000),
  -- Up to two option names in display order, for example {Size,Colour}.
  option_names text[] not null default '{}' check (cardinality(option_names) <= 2),
  -- Storage paths in the product-images bucket, {business_id}/{product_id}/{uuid}.webp;
  -- the first is the cover. Every path must sit in this product's own folder.
  images text[] not null default '{}' check (
    cardinality(images) <= 8
    and array_position(images, null) is null
    and array_to_string(images, '|')
      ~ ('^(' || business_id::text || '/' || id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp(\||$))*$')
  ),
  status text not null default 'active' check (status in ('active', 'hidden')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, category_id) references categories (business_id, id)
    on delete set null (category_id)
);

create index products_business_created_idx on products (business_id, created_at desc);
create index products_business_category_idx on products (business_id, category_id);
create index products_business_name_idx on products (business_id, lower(name));

-- product_variants -------------------------------------------------------------

create table product_variants (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  product_id uuid not null,
  sku text not null check (length(trim(sku)) between 1 and 64 and sku = trim(sku)),
  barcode text not null default '' check (length(barcode) <= 64),
  -- Option values keyed by the product's option names, for example {"Size": "L"}.
  options jsonb not null default '{}' check (
    jsonb_typeof(options) = 'object' and pg_column_size(options) <= 2048
  ),
  retail_price bigint not null check (retail_price between 0 and 100000000000),
  stock_qty integer check (stock_qty between 0 and 100000000),
  low_stock_level integer check (low_stock_level between 0 and 100000000),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, product_id) references products (business_id, id) on delete cascade
);

-- SKUs are unique per business regardless of letter case.
create unique index product_variants_sku_idx on product_variants (business_id, lower(sku));
create index product_variants_product_idx on product_variants (business_id, product_id, position);

-- import_jobs ------------------------------------------------------------------

create table import_jobs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  created_by uuid references users (id) on delete set null,
  file_name text not null check (length(file_name) <= 255),
  -- Spreadsheet column for each product field, reused for the next import.
  mapping jsonb not null check (
    jsonb_typeof(mapping) = 'object' and pg_column_size(mapping) <= 8192
  ),
  mode text not null check (mode in ('upsert', 'update_only')),
  status text not null default 'running' check (status in ('running', 'done', 'failed')),
  total_rows integer not null default 0 check (total_rows >= 0),
  created_count integer not null default 0 check (created_count >= 0),
  updated_count integer not null default 0 check (updated_count >= 0),
  unchanged_count integer not null default 0 check (unchanged_count >= 0),
  skipped_count integer not null default 0 check (skipped_count >= 0),
  failed_count integer not null default 0 check (failed_count >= 0),
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index import_jobs_business_created_idx on import_jobs (business_id, created_at desc);

-- Triggers, row-level security and grants --------------------------------------

do $$
declare
  t text;
  api_role text;
begin
  foreach t in array array['categories', 'products', 'product_variants', 'import_jobs'] loop
    execute format(
      'create trigger %I before update on %I for each row execute function app.touch_updated_at()',
      t || '_updated_at', t);
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    foreach api_role in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = api_role) then
        execute format('revoke all on %I from %I', t, api_role);
      end if;
    end loop;
  end loop;

  -- Owners and staff both manage products (docs/glossary.md), so every member of
  -- the current business may read and write its catalog rows.
  foreach t in array array['categories', 'products', 'product_variants'] loop
    execute format(
      'create policy %I on %I for all to dealer_app
         using (business_id = (select app.current_business_id()))
         with check (business_id = (select app.current_business_id()))',
      t || '_current_all', t);
  end loop;
end
$$;

-- Import records are an audit trail. A member starts one as themselves, can update
-- the progress of a running one, and cannot change or delete a finished one.
create policy import_jobs_current_select on import_jobs for select to dealer_app
  using (business_id = (select app.current_business_id()));

create policy import_jobs_current_insert on import_jobs for insert to dealer_app
  with check (
    business_id = (select app.current_business_id())
    and created_by = (select app.current_user_id())
    and status = 'running'
    and finished_at is null
  );

create policy import_jobs_running_update on import_jobs for update to dealer_app
  using (business_id = (select app.current_business_id()) and status = 'running')
  with check (business_id = (select app.current_business_id()));

-- Inserts keep table grants because Drizzle names every column in an insert;
-- the policies above pin business_id. Updates are limited to editable columns.
grant select, insert, delete on categories, products, product_variants to dealer_app;
grant update (name, slug, image_path, position) on categories to dealer_app;
grant update (category_id, name, description, brand, tag, unit, pack_size, min_order_qty,
  option_names, images, status) on products to dealer_app;
grant update (sku, barcode, options, retail_price, stock_qty, low_stock_level, position)
  on product_variants to dealer_app;
grant select, insert on import_jobs to dealer_app;
grant update (status, total_rows, created_count, updated_count, unchanged_count, skipped_count,
  failed_count, finished_at) on import_jobs to dealer_app;

-- M3 ticket 10, part 1: trade prices for approved buyers (docs/specs/M3-pricing.md).
--
-- A store page shows an approved buyer the prices of their list. The page reads the
-- catalog as a guest (withStore) and then asks these functions, in a withUser
-- transaction (app.user_id only), for that one buyer's prices. Each function checks
-- that the caller is a member of the buyer business and that the buyer's record
-- with the store is approved; otherwise it returns nothing, never an error, so a
-- caller learns nothing about lists they are not entitled to.
--
-- Prices are resolved in TypeScript (resolvePrices in src/modules/pricing/rules.ts)
-- from the inputs app.trade_prices returns. app.trade_catalog_page also resolves
-- them in SQL, only so that a product page can be filtered and sorted by the
-- buyer's price; its rounding is the same as takePercentOff in src/lib/money.ts
-- (half up to the cent, once per variant), and a test checks the two agree.

-- The approved list of a buyer business at a store, for a caller who is a member of
-- that business. Internal: only the functions below call it.
create or replace function app.trade_list_for(store_slug text, buyer_id uuid)
  returns table (
    seller_id uuid, list_id uuid, label text, percent_off_bp integer,
    show_retail_strike boolean
  )
  language sql stable security definer
  set search_path = ''
  as $$
    select t.business_id, l.id, l.label, l.percent_off_bp, l.show_retail_strike
    from public.trade_access t
    join public.price_lists l on l.business_id = t.business_id and l.id = t.price_list_id
    where t.business_id = app.store_id_for_slug(store_slug)
      and t.buyer_business_id = buyer_id
      and t.status = 'approved'
      and not l.is_retail
      and app.setting_business_id() is null
      and app.current_user_id() is not null
      and app.is_member_of(buyer_id)
  $$;

-- The inputs to resolve one buyer's prices for up to 200 variants of the store's
-- active products: Retail, the list's entered price (or null) and the list's rule.
-- Nothing when the caller is not entitled; unknown or inactive variants are left out.
create or replace function app.trade_prices(store_slug text, buyer_id uuid, variant_ids uuid[])
  returns table (
    variant_id uuid, retail_price bigint, entered_price bigint, list_id uuid,
    list_label text, percent_off_bp integer, show_retail_strike boolean
  )
  language plpgsql stable security definer
  set search_path = ''
as $$
begin
  if variant_ids is null or cardinality(variant_ids) > 200 then
    raise exception 'at most 200 variants' using errcode = '22023';
  end if;
  return query
    select v.id, v.retail_price, pr.price, list.list_id, list.label, list.percent_off_bp,
      list.show_retail_strike
    from app.trade_list_for(store_slug, buyer_id) list
    join public.product_variants v on v.business_id = list.seller_id
    join public.products p on p.business_id = v.business_id and p.id = v.product_id
    left join public.prices pr on pr.business_id = v.business_id
      and pr.price_list_id = list.list_id and pr.variant_id = v.id
    where v.id = any (variant_ids) and p.status = 'active';
end
$$;

-- One page of the store's active products with at least one variant, filtered and
-- sorted like listStoreProducts (src/modules/catalog/store.ts) but on this buyer's
-- prices: product ids in order, each product's lowest and highest price for the
-- buyer, and the matching total. Nothing when the caller is not entitled.
--   search_pattern: an ILIKE pattern, already escaped by the caller, or null
--   sort: 'featured' | 'newest' | 'price_asc' | 'price_desc'
create or replace function app.trade_catalog_page(
  store_slug text, buyer_id uuid, search_pattern text, category_slug text, brand_name text,
  min_price bigint, max_price bigint, in_stock boolean, featured_only boolean, sort text,
  page_size integer, page_offset integer
) returns table (product_id uuid, low_price bigint, high_price bigint, total bigint)
  language plpgsql stable security definer
  set search_path = ''
as $$
begin
  -- A null would slip past "not in" and "not between", and LIMIT NULL means all rows.
  if sort is null or sort not in ('featured', 'newest', 'price_asc', 'price_desc') then
    raise exception 'unknown sort' using errcode = '22023';
  end if;
  if page_size is null or page_offset is null
    or page_size not between 1 and 100 or page_offset not between 0 and 100000 then
    raise exception 'page out of range' using errcode = '22023';
  end if;
  if in_stock is null or featured_only is null then
    raise exception 'missing filter' using errcode = '22023';
  end if;
  if char_length(search_pattern) > 300 then
    raise exception 'search too long' using errcode = '22023';
  end if;
  return query
    with list as (
      select * from app.trade_list_for(store_slug, buyer_id)
    ),
    cards as (
      select p.id, p.featured, p.created_at, v.low, v.high, v.out_of_stock
      from list
      join public.products p on p.business_id = list.seller_id
      cross join lateral (
        select min(resolved.price) as low, max(resolved.price) as high,
          -- Untracked stock (null) counts as available, so only every variant at zero is out.
          coalesce(bool_and(pv.stock_qty is not null and pv.stock_qty <= 0), false)
            as out_of_stock
        from public.product_variants pv
        left join public.prices pr on pr.business_id = pv.business_id
          and pr.price_list_id = list.list_id and pr.variant_id = pv.id
        cross join lateral (
          select coalesce(
            pr.price,
            case when list.percent_off_bp is null then pv.retail_price
              else (pv.retail_price * (10000 - list.percent_off_bp) + 5000) / 10000 end
          ) as price
        ) resolved
        where pv.business_id = p.business_id and pv.product_id = p.id
      ) v
      where p.status = 'active'
        and v.low is not null
        and (search_pattern is null or p.name ilike search_pattern
          or p.brand ilike search_pattern
          or exists (select 1 from public.product_variants s
            where s.business_id = p.business_id and s.product_id = p.id
              and s.sku ilike search_pattern))
        and (category_slug is null or p.category_id = (
          select c.id from public.categories c
          where c.business_id = p.business_id and c.slug = category_slug))
        and (brand_name is null or lower(p.brand) = lower(brand_name))
        and (not featured_only or p.featured)
    ),
    matching as (
      select * from cards
      where (min_price is null or cards.low >= min_price)
        and (max_price is null or cards.low <= max_price)
        and (not in_stock or not cards.out_of_stock)
    )
    select m.id, m.low, m.high, count(*) over ()
    from matching m
    order by
      case when sort = 'featured' then m.featured end desc,
      case when sort = 'price_asc' then m.low end asc,
      case when sort = 'price_desc' then m.low end desc,
      m.created_at desc, m.id
    limit page_size offset page_offset;
end
$$;

-- Execute rights: the app role only, except app.trade_list_for, which only the
-- functions above call. The API roles never reach the app schema.
do $$
declare
  fn text;
  api_role text;
begin
  foreach fn in array array[
    'app.trade_list_for(text, uuid)', 'app.trade_prices(text, uuid, uuid[])',
    'app.trade_catalog_page(text, uuid, text, text, text, bigint, bigint, boolean, boolean, text, integer, integer)'
  ] loop
    execute format('revoke execute on function %s from public', fn);
    foreach api_role in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = api_role) then
        execute format('revoke execute on function %s from %I', fn, api_role);
      end if;
    end loop;
  end loop;
  grant execute on function app.trade_prices(text, uuid, uuid[]) to dealer_app;
  grant execute on function app.trade_catalog_page(
    text, uuid, text, text, text, bigint, bigint, boolean, boolean, text, integer, integer
  ) to dealer_app;
end
$$;

-- The definer functions must run as a role that is not subject to row-level
-- security, or they would see only what the caller sees.
do $$
begin
  if exists (
    select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid in (
      'app.trade_list_for(text, uuid)'::regprocedure,
      'app.trade_prices(text, uuid, uuid[])'::regprocedure,
      'app.trade_catalog_page(text, uuid, text, text, text, bigint, bigint, boolean, boolean, text, integer, integer)'::regprocedure
    ) and not (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
  end if;
end
$$;

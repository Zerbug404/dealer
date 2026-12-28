-- 0031 Orders and bills keep the unit (decision 0034; needs approval before it is applied to the
-- live database)
--
-- A quantity on an order or bill now says what it counts: 24 pieces, 6 boxes. The unit is copied
-- from the product when the order is made, and from the order when the bill is issued, so later
-- product changes never alter either. Lines from before this keep no unit and show only the
-- number.
--
-- This adds one empty column to two tables and redefines five functions with the same inputs and
-- outputs. The app from before this release keeps working: it sends no unit, so none is checked,
-- and it ignores the new values. dealer_app may update only the quantity and line total of an
-- order line (0017), so nothing can change a saved unit.

-- Give up rather than hold up checkouts while waiting for a lock.
set local lock_timeout = '5s';

-- The same length as products.unit (0007).
alter table order_items add column unit text check (length(trim(unit)) between 1 and 20);
alter table bill_items add column unit text check (length(trim(unit)) between 1 and 20);

-- As in 0017, and copies each product's unit. A line may carry the unit the buyer reviewed
-- ("unit", text); when the product now has another, the outcome is 'unit' and nothing is saved.
create or replace function app.submit_order(
  store_slug text, buyer_id uuid, session uuid, lines jsonb, details jsonb,
  expected_total bigint
) returns table (
  outcome text, order_id uuid, order_number bigint, order_prefix text, order_token text,
  order_total bigint
)
  language plpgsql volatile security definer
  set search_path = ''
as $$
declare
  caller uuid := app.current_user_id();
  seller public.businesses%rowtype;
  checkout jsonb;
  list record;
  retail record;
  priced jsonb;
  priced_count integer;
  all_available boolean;
  all_quantities boolean;
  all_units boolean;
  sum_subtotal bigint;
  fee bigint := 0;
  free_over bigint;
  method text;
  customer text;
  phone text;
  shop text;
  address text;
  buyer_note text;
  prefix text;
  next_number bigint;
  new_id uuid;
  new_token text;
begin
  if app.setting_business_id() is not null or session is null or expected_total is null then
    raise exception 'not a checkout' using errcode = '22023';
  end if;
  if jsonb_typeof(lines) is distinct from 'array' then
    raise exception 'an order has 1 to 100 lines' using errcode = '22023';
  end if;
  if jsonb_array_length(lines) not between 1 and 100 then
    raise exception 'an order has 1 to 100 lines' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(lines) l
    where jsonb_typeof(l) <> 'object'
      or coalesce(l ->> 'variantId', '')
        !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(l -> 'quantity') is distinct from 'number'
      or (l ? 'unit' and jsonb_typeof(l -> 'unit') <> 'string')
      or case when (l ->> 'quantity') ~ '^[0-9]{1,6}$'
        then (l ->> 'quantity')::integer not between 1 and 100000 else true end
  ) then
    raise exception 'bad order line' using errcode = '22023';
  end if;
  if (select count(distinct lower(l ->> 'variantId')) from jsonb_array_elements(lines) l)
    <> jsonb_array_length(lines) then
    raise exception 'repeated order line' using errcode = '22023';
  end if;
  if jsonb_typeof(details) is distinct from 'object' then
    raise exception 'bad order details' using errcode = '22023';
  end if;
  method := details ->> 'method';
  customer := nullif(btrim(details ->> 'name'), '');
  phone := details ->> 'phone';
  shop := nullif(btrim(details ->> 'shopName'), '');
  address := nullif(btrim(details ->> 'address'), '');
  buyer_note := nullif(btrim(details ->> 'note'), '');
  if customer is null or char_length(customer) > 120
    or phone is null or phone !~ '^[0-9]{9,15}$'
    or char_length(shop) > 120 or char_length(address) > 500 or char_length(buyer_note) > 500
    or not app.is_clean_text(customer, false) or not app.is_clean_text(shop, false)
    or not app.is_clean_text(address, true) or not app.is_clean_text(buyer_note, true)
    or method is null or method not in ('pickup', 'delivery')
    or (method = 'delivery' and address is null) then
    raise exception 'bad order details' using errcode = '22023';
  end if;

  select * into seller from public.businesses b
  where b.id = app.store_id_for_slug(store_slug);
  if not found then
    return query select 'refused'::text, null::uuid, null::bigint, null::text, null::text,
      null::bigint;
    return;
  end if;
  -- Members of the seller never order from their own store, and a buyer business is
  -- used only by its own members.
  if (caller is not null and app.is_member_of(seller.id)) or (buyer_id is not null and (
    caller is null or buyer_id = seller.id or not app.is_member_of(buyer_id)
  )) then
    return query select 'refused'::text, null::uuid, null::bigint, null::text, null::text,
      null::bigint;
    return;
  end if;

  checkout := coalesce(seller.settings -> 'checkout', '{}');
  if (method = 'pickup' and checkout -> 'pickup' = 'false'::jsonb)
    or (method = 'delivery' and checkout -> 'delivery' is distinct from 'true'::jsonb) then
    return query select 'method'::text, null::uuid, null::bigint, null::text, null::text,
      null::bigint;
    return;
  end if;

  -- Every attempt counts against its own session first. The store-wide limit below is
  -- spent only by submits that are about to save an order, so probes cannot use it up.
  if not app.hit_rate_limit('order-submit:session:' || session::text, 10, 3600) then
    return query select 'limited'::text, null::uuid, null::bigint, null::text, null::text,
      null::bigint;
    return;
  end if;

  -- The buyer's approved list at this store, when there is one; otherwise Retail.
  select null::uuid as seller_id, null::uuid as list_id, null::text as label,
    null::integer as percent_off_bp, null::boolean as show_retail_strike
  into list;
  if buyer_id is not null then
    select * into list from app.trade_list_for(store_slug, buyer_id);
  end if;
  select l.name, l.label into retail from public.price_lists l
  where l.business_id = seller.id and l.is_retail;

  -- One priced row per line the store can sell (the same rounding as takePercentOff
  -- in src/modules/pricing/rules.ts and app.trade_catalog_page).
  select coalesce(jsonb_agg(jsonb_build_object(
      'position', l.ordinality,
      'variant_id', v.id,
      'quantity', (l.value ->> 'quantity')::integer,
      'product_name', p.name,
      'variant_label', coalesce((
        select string_agg(o.name || ': ' || (v.options ->> o.name), ', ' order by o.n)
        from unnest(p.option_names) with ordinality o (name, n)
        where coalesce(v.options ->> o.name, '') <> ''
      ), ''),
      'sku', v.sku,
      'unit', p.unit,
      'unit_ok', coalesce(l.value ->> 'unit' = p.unit, true),
      'unit_price', coalesce(
        pr.price,
        case when list.list_id is null or list.percent_off_bp is null then v.retail_price
          else (v.retail_price * (10000 - list.percent_off_bp) + 5000) / 10000 end
      ),
      'available', p.status = 'active' and (v.stock_qty is null or v.stock_qty > 0),
      'quantity_ok', (l.value ->> 'quantity')::integer >= p.min_order_qty
        and (l.value ->> 'quantity')::integer % p.pack_size = 0
    )), '[]')
  into priced
  from jsonb_array_elements(lines) with ordinality l (value, ordinality)
  join public.product_variants v
    on v.business_id = seller.id and v.id = (l.value ->> 'variantId')::uuid
  join public.products p on p.business_id = v.business_id and p.id = v.product_id
  left join public.prices pr on list.list_id is not null and pr.business_id = v.business_id
    and pr.price_list_id = list.list_id and pr.variant_id = v.id;

  select count(*), coalesce(bool_and(x.available), false), coalesce(bool_and(x.quantity_ok), false),
    coalesce(bool_and(x.unit_ok), false), coalesce(sum(x.unit_price * x.quantity), 0)
  into priced_count, all_available, all_quantities, all_units, sum_subtotal
  from jsonb_to_recordset(priced) as x (unit_price bigint, quantity integer, available boolean,
    quantity_ok boolean, unit_ok boolean);

  if priced_count < jsonb_array_length(lines) or not all_available then
    return query select 'unavailable'::text, null::uuid, null::bigint, null::text, null::text,
      null::bigint;
    return;
  end if;
  -- Before the quantity: 24 of another unit is not what the buyer reviewed.
  if not all_units then
    return query select 'unit'::text, null::uuid, null::bigint, null::text, null::text,
      null::bigint;
    return;
  end if;
  if not all_quantities then
    return query select 'quantity'::text, null::uuid, null::bigint, null::text, null::text,
      null::bigint;
    return;
  end if;

  if method = 'delivery' then
    fee := coalesce(app.settings_cents(checkout -> 'deliveryFee'), 0);
    free_over := app.settings_cents(checkout -> 'freeDeliveryOver');
    if free_over is not null and sum_subtotal >= free_over then
      fee := 0;
    end if;
  end if;
  if sum_subtotal + fee <> expected_total then
    return query select 'changed'::text, null::uuid, null::bigint, null::text, null::text,
      null::bigint;
    return;
  end if;

  if not app.hit_rate_limit('order-submit:store:' || seller.id::text, 300, 3600) then
    return query select 'limited'::text, null::uuid, null::bigint, null::text, null::text,
      null::bigint;
    return;
  end if;

  prefix := coalesce(
    (select checkout ->> 'orderPrefix' where (checkout ->> 'orderPrefix') ~ '^[A-Z]{2,6}$'),
    app.default_order_prefix(seller.name)
  );
  -- 32 bytes from two random UUIDs (gen_random_uuid uses the strong random source;
  -- 244 random bits), in URL-safe base64 without padding: 43 characters.
  new_token := translate(rtrim(encode(decode(
    replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
    'hex'), 'base64'), '='), '+/', '-_');

  -- The row lock on the seller orders concurrent submits; a rolled-back submit
  -- gives its number back, so numbers never skip.
  update public.businesses b set next_order_no = b.next_order_no + 1
  where b.id = seller.id
  returning b.next_order_no - 1 into next_number;

  insert into public.orders (
    business_id, buyer_business_id, buyer_user_id, number, number_prefix, token, source,
    customer_name, customer_phone, shop_name, delivery_method, delivery_address, note,
    store_name, price_list_name, price_list_label, trade, subtotal, delivery_fee, total, currency,
    session_id
  ) values (
    seller.id, buyer_id, caller, next_number, prefix, new_token,
    case when buyer_id is null then 'guest' else 'business' end,
    customer, phone, shop, method, case when method = 'delivery' then address end, buyer_note,
    seller.name,
    coalesce((select l.name from public.price_lists l
      where list.list_id is not null and l.id = list.list_id), retail.name, 'Retail'),
    coalesce(list.label, retail.label, 'Retail'),
    list.list_id is not null,
    sum_subtotal, fee, sum_subtotal + fee, seller.currency, session
  ) returning id into new_id;

  insert into public.order_items (
    business_id, order_id, variant_id, product_name, variant_label, sku, unit_price, quantity,
    line_total, position, unit
  )
  select seller.id, new_id, x.variant_id, x.product_name, x.variant_label, x.sku, x.unit_price,
    x.quantity, x.unit_price * x.quantity, x.position, x.unit
  from jsonb_to_recordset(priced) as x (position integer, variant_id uuid, quantity integer,
    product_name text, variant_label text, sku text, unit_price bigint, unit text);

  insert into public.order_activity (business_id, order_id, actor_user_id, kind)
  values (seller.id, new_id, caller, 'created');
  insert into public.analytics_events (business_id, session_id, kind)
  values (seller.id, session, 'order_submitted');

  return query select 'created'::text, new_id, next_number, prefix, new_token,
    sum_subtotal + fee;
end
$$;

-- As in 0029, and lines with another unit than the saved ones are not the same order.
create or replace function app.find_submission(
  store_slug text, submission uuid, buyer_id uuid, lines jsonb, details jsonb
) returns table (
  outcome text, order_id uuid, order_number bigint, order_prefix text, order_token text,
  order_total bigint, order_lines integer, order_same boolean
)
  language plpgsql volatile security definer
  set search_path = ''
as $$
declare
  caller uuid := app.current_user_id();
  seller_id uuid;
  found_order public.orders%rowtype;
  line_count integer;
  same boolean;
  link text;
begin
  if app.setting_business_id() is not null or submission is null
    or jsonb_typeof(lines) is distinct from 'array'
    or (details is not null and jsonb_typeof(details) <> 'object') then
    raise exception 'not a checkout' using errcode = '22023';
  end if;
  seller_id := app.store_id_for_slug(store_slug);
  if seller_id is null then
    return query select 'refused'::text, null::uuid, null::bigint, null::text, null::text,
      null::bigint, null::integer, null::boolean;
    return;
  end if;

  -- Wait for a submit with the same id to finish, then look: its order is visible by then.
  perform pg_advisory_xact_lock(hashtextextended('order-submission:' || submission::text, 0));
  select * into found_order from public.orders o
  where o.business_id = seller_id and o.submission_id = submission;
  if not found then
    return query select 'none'::text, null::uuid, null::bigint, null::text, null::text,
      null::bigint, null::integer, null::boolean;
    return;
  end if;
  -- A guest's order goes to whoever holds the id, a signed-in person's only to them. An order
  -- whose customer, or whose person buying for a business, was deleted goes to nobody.
  if found_order.submitted_at < now() - interval '24 hours' or found_order.customer_phone = ''
    or (found_order.buyer_user_id is null and found_order.source <> 'guest')
    or (found_order.buyer_user_id is not null
      and found_order.buyer_user_id is distinct from caller) then
    return query select 'used'::text, null::uuid, null::bigint, null::text, null::text,
      null::bigint, null::integer, null::boolean;
    return;
  end if;

  select count(*) into line_count from public.order_items i
  where i.business_id = seller_id and i.order_id = found_order.id;
  same := found_order.buyer_business_id is not distinct from buyer_id
    and line_count = jsonb_array_length(lines)
    and not exists (
      select 1 from public.order_items i
      where i.business_id = seller_id and i.order_id = found_order.id
        and not exists (
          select 1 from jsonb_array_elements(lines) l
          where lower(l ->> 'variantId') = i.variant_id::text
            and l ->> 'quantity' = i.quantity::text
            and coalesce(l ->> 'unit' = i.unit, true)
        )
    );
  if details is not null then
    -- Cleaned as app.submit_order cleans them.
    same := same and (
      found_order.customer_name, found_order.customer_phone, found_order.shop_name,
      found_order.delivery_method, found_order.delivery_address, found_order.note
    ) is not distinct from (
      nullif(btrim(details ->> 'name'), ''), details ->> 'phone',
      nullif(btrim(details ->> 'shopName'), ''), details ->> 'method',
      case when details ->> 'method' = 'delivery'
        then nullif(btrim(details ->> 'address'), '') end,
      nullif(btrim(details ->> 'note'), '')
    );
  end if;
  if not exists (
    select 1 from public.order_activity a
    where a.business_id = seller_id and a.order_id = found_order.id and a.kind = 'link_replaced'
  ) then
    link := found_order.token;
  end if;
  return query select 'saved'::text, found_order.id, found_order.number,
    found_order.number_prefix, link, found_order.total, line_count, same;
end
$$;

-- As in 0019, and copies the unit of each order line.
create or replace function app.issue_bill(target_order uuid)
  returns table (bill_id uuid, bill_number bigint, bill_prefix text)
  language plpgsql security definer
  set search_path = ''
as $$
declare
  biz uuid := app.current_business_id();
  ord record;
  seller record;
  billing jsonb;
  checkout jsonb;
  vat_on boolean;
  rate integer := 0;
  taxable bigint;
  vat_amount bigint;
  prefix text;
  next_number bigint;
  new_id uuid;
begin
  if biz is null then
    raise exception 'not a member of this business' using errcode = '42501';
  end if;

  select o.id, o.status, o.number, o.number_prefix, o.customer_name, o.shop_name, o.customer_phone, o.delivery_address,
    o.subtotal, o.discount, o.delivery_fee, o.currency
  into ord from public.orders o
  where o.business_id = biz and o.id = target_order
  for update;
  if not found then
    raise exception 'order not found' using errcode = 'P0002';
  end if;
  if ord.status not in ('confirmed', 'completed') then
    raise exception 'only a confirmed or completed order can be billed' using errcode = '23514';
  end if;
  if exists (select 1 from public.bills b where b.business_id = biz and b.order_id = ord.id) then
    raise exception 'this order already has a bill' using errcode = '23505';
  end if;

  select b.name, b.legal_name, b.address, b.whatsapp, b.settings into seller
  from public.businesses b where b.id = biz
  for update;
  billing := coalesce(seller.settings -> 'billing', '{}'::jsonb);
  checkout := coalesce(seller.settings -> 'checkout', '{}'::jsonb);

  -- The same reading as src/modules/billing/billing-settings.ts: VAT only when turned on;
  -- a missing or invalid rate means 18 %.
  vat_on := coalesce(billing -> 'vat' -> 'enabled' = 'true'::jsonb, false);
  if vat_on then
    rate := case when jsonb_typeof(billing -> 'vat' -> 'rateBp') = 'number'
      and (billing -> 'vat' ->> 'rateBp') ~ '^[0-9]{1,5}$'
      and (billing -> 'vat' ->> 'rateBp')::integer between 1 and 10000
      then (billing -> 'vat' ->> 'rateBp')::integer else 1800 end;
  end if;
  taxable := ord.subtotal - ord.discount + ord.delivery_fee;
  vat_amount := (taxable * rate + 5000) / 10000;

  prefix := coalesce(
    (select checkout ->> 'orderPrefix' where (checkout ->> 'orderPrefix') ~ '^[A-Z]{2,6}$'),
    app.default_order_prefix(seller.name)
  );

  update public.businesses b set next_bill_no = b.next_bill_no + 1
  where b.id = biz
  returning b.next_bill_no - 1 into next_number;

  insert into public.bills (
    business_id, order_id, order_number, order_prefix, number, number_prefix, label, issued_by,
    seller, buyer, footer, currency, vat_rate_bp, subtotal, discount, delivery_fee, vat, total
  ) values (
    biz, ord.id, ord.number, ord.number_prefix, next_number, prefix,
    case when billing -> 'invoiceLabel' = '"invoice"'::jsonb then 'invoice' else 'bill' end,
    app.current_user_id(),
    jsonb_strip_nulls(jsonb_build_object(
      'name', coalesce(seller.legal_name, seller.name),
      'tradingName', case when seller.legal_name is not null then seller.name end,
      'address', seller.address,
      'phone', nullif(seller.whatsapp, ''),
      'vatNumber', case when vat_on and jsonb_typeof(billing -> 'vat' -> 'number') = 'string'
        and char_length(billing -> 'vat' ->> 'number') between 1 and 40
        then billing -> 'vat' ->> 'number' end
    )),
    jsonb_strip_nulls(jsonb_build_object(
      'name', ord.customer_name, 'shop', ord.shop_name, 'phone', ord.customer_phone,
      'address', ord.delivery_address
    )),
    case when jsonb_typeof(billing -> 'footer') = 'string'
      and char_length(billing ->> 'footer') between 1 and 500 then billing ->> 'footer' end,
    ord.currency, rate, ord.subtotal, ord.discount, ord.delivery_fee, vat_amount,
    taxable + vat_amount
  ) returning id into new_id;

  insert into public.bill_items (
    business_id, bill_id, position, product_name, variant_label, sku, unit_price, quantity,
    line_total, unit
  )
  select biz, new_id, (row_number() over (order by i.position, i.created_at, i.id))::integer,
    i.product_name, i.variant_label, i.sku, i.unit_price, i.quantity, i.line_total, i.unit
  from public.order_items i
  where i.business_id = biz and i.order_id = ord.id;

  insert into public.order_activity (business_id, order_id, actor_user_id, kind, details)
  values (biz, ord.id, app.current_user_id(), 'bill',
    jsonb_build_object('number', next_number, 'prefix', prefix));

  return query select new_id, next_number, prefix;
end
$$;

-- As in 0029, and each line has its unit (null for an order from before 0031). It is part of what
-- was ordered, like the quantity, so the short view has it too.
create or replace function app.open_order(order_token text, browser_hash text) returns table (
  viewer text, way_in text, shown boolean, amounts_shown boolean, order_id uuid,
  number bigint, number_prefix text, status text, store_name text, store_slug text,
  store_whatsapp text, store_time_zone text, customer_initial text, customer_name text,
  customer_phone text, shop_name text, delivery_method text, delivery_address text, note text,
  price_list_label text, subtotal bigint, delivery_fee bigint, discount bigint, total bigint,
  currency text, decline_reason text, cancel_reason text, submitted_at timestamptz,
  confirmed_at timestamptz, completed_at timestamptz, declined_at timestamptz,
  cancelled_at timestamptz, lines jsonb
)
  language sql stable security definer
  set search_path = ''
  as $$
    select s.viewer,
      case when s.viewer is not null or o.customer_phone = '' then null
        when o.source = 'business' then 'sign_in' else 'number' end,
      s.shown, s.amounts,
      case when s.viewer = 'seller' then o.id end,
      case when s.shown then o.number end, case when s.shown then o.number_prefix end,
      case when s.shown then o.status end, case when s.shown then o.store_name end,
      case when s.shown then b.slug end, case when s.shown then b.whatsapp end,
      case when s.shown then b.time_zone end,
      case when s.shown and o.customer_phone <> '' then upper(left(o.customer_name, 1)) end,
      case when s.full_view then o.customer_name end,
      case when s.full_view then o.customer_phone end,
      case when s.full_view then o.shop_name end,
      case when s.amounts then o.delivery_method end,
      case when s.full_view then o.delivery_address end,
      case when s.full_view then o.note end,
      case when s.amounts then o.price_list_label end, case when s.amounts then o.subtotal end,
      case when s.amounts then o.delivery_fee end, case when s.amounts then o.discount end,
      case when s.amounts then o.total end, case when s.amounts then o.currency::text end,
      case when s.full_view then o.decline_reason end,
      case when s.full_view then o.cancel_reason end,
      case when s.shown then o.submitted_at end, case when s.shown then o.confirmed_at end,
      case when s.shown then o.completed_at end, case when s.shown then o.declined_at end,
      case when s.shown then o.cancelled_at end,
      case when s.shown then coalesce((
        select jsonb_agg(jsonb_build_object(
          'productName', i.product_name, 'variantLabel', i.variant_label, 'quantity', i.quantity,
          'unit', i.unit,
          'unitPrice', case when s.amounts then i.unit_price end,
          'lineTotal', case when s.amounts then i.line_total end
        ) order by i.position, i.created_at)
        from public.order_items i where i.business_id = o.business_id and i.order_id = o.id
      ), '[]') end
    from public.orders o
    join public.businesses b on b.id = o.business_id
    cross join lateral (select app.order_viewer(o.id, browser_hash) as viewer) v
    cross join lateral (
      select v.viewer, v.viewer is not null as full_view,
        v.viewer is not null or b.status = 'active' as shown,
        v.viewer is not null
          or (b.status = 'active' and not o.trade and o.discount = 0) as amounts
    ) s
    where order_token ~ '^[A-Za-z0-9_-]{43}$' and o.token = order_token
  $$;

-- As in 0029, and each line has its unit.
create or replace function app.open_order_bill(order_token text, browser_hash text)
  returns table (
    order_number bigint, order_prefix text, number bigint, number_prefix text, label text,
    issued_at timestamptz, seller jsonb, buyer jsonb, footer text, currency text,
    vat_rate_bp integer, subtotal bigint, discount bigint, delivery_fee bigint, vat bigint,
    total bigint, paid_total bigint, payment_status text, voided_at timestamptz,
    store_time_zone text, lines jsonb
  )
  language sql stable security definer
  set search_path = ''
  as $$
    select o.number, o.number_prefix, bl.number, bl.number_prefix, bl.label, bl.issued_at,
      bl.seller, bl.buyer, bl.footer, bl.currency::text, bl.vat_rate_bp, bl.subtotal,
      bl.discount, bl.delivery_fee, bl.vat, bl.total, bl.paid_total, bl.payment_status,
      bl.voided_at, b.time_zone,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'productName', i.product_name, 'variantLabel', i.variant_label, 'sku', i.sku,
          'unitPrice', i.unit_price, 'quantity', i.quantity, 'unit', i.unit,
          'lineTotal', i.line_total
        ) order by i.position)
        from public.bill_items i where i.business_id = bl.business_id and i.bill_id = bl.id
      ), '[]')
    from public.orders o
    join public.bills bl on bl.business_id = o.business_id and bl.order_id = o.id
    join public.businesses b on b.id = o.business_id
    where order_token ~ '^[A-Za-z0-9_-]{43}$' and o.token = order_token
      and app.order_viewer(o.id, browser_hash) is not null
  $$;

-- Execute rights, again: replacing a function keeps them, and this makes sure.
do $$
declare
  fn text;
  api_role text;
begin
  foreach fn in array array[
    'app.submit_order(text, uuid, uuid, jsonb, jsonb, bigint)',
    'app.find_submission(text, uuid, uuid, jsonb, jsonb)',
    'app.issue_bill(uuid)',
    'app.open_order(text, text)',
    'app.open_order_bill(text, text)'
  ] loop
    execute format('revoke execute on function %s from public', fn);
    foreach api_role in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = api_role) then
        execute format('revoke execute on function %s from %I', fn, api_role);
      end if;
    end loop;
    execute format('grant execute on function %s to dealer_app', fn);
    -- They reach tables with forced row-level security (as in 0017).
    if exists (
      select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
      where p.oid = fn::regprocedure and not (r.rolsuper or r.rolbypassrls)
    ) then
      raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
    end if;
  end loop;
end
$$;

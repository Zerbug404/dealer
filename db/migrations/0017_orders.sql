-- M4 ticket 1: orders (docs/specs/M4-orders.md, decisions 0004 and 0011).
--
-- An order is created only by app.submit_order, which prices every line inside the
-- database from Retail or the buyer's approved list, so nothing a browser sends can
-- change a price. The seller's members then read and work the order through
-- row-level security; buyers reach their own orders only through definer
-- functions (by the order link token, or as members of the buying business).
-- Orders, lines and activity are never deleted, except that a pending order's
-- lines can be removed by the seller (recorded in the activity).

-- orders ----------------------------------------------------------------------------

create table orders (
  id uuid primary key default gen_random_uuid(),
  -- The seller. Restrict: orders are never hard-deleted (docs/rules/money.md).
  business_id uuid not null references businesses (id) on delete restrict,
  -- The buying business for a signed-in buyer's order; null for a guest.
  buyer_business_id uuid references businesses (id) on delete set null,
  buyer_user_id uuid references users (id) on delete set null,
  number bigint not null check (number >= 1),
  -- Copied when the order is made, so a later prefix change renames nothing.
  number_prefix text not null check (number_prefix ~ '^[A-Z]{2,6}$'),
  -- 32 random bytes in URL-safe base64, for the order link /o/{token}.
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{43}$'),
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'completed', 'declined', 'cancelled')),
  source text not null check (source in ('guest', 'business')),
  customer_name text not null check (char_length(customer_name) between 1 and 120),
  -- International digits only, for example 94771234567.
  customer_phone text not null check (customer_phone ~ '^[0-9]{9,15}$'),
  shop_name text check (char_length(shop_name) between 1 and 120),
  delivery_method text not null check (delivery_method in ('pickup', 'delivery')),
  delivery_address text check (char_length(delivery_address) between 1 and 500),
  note text check (char_length(note) between 1 and 500),
  store_name text not null,
  -- The seller's own name for the list, and the label the buyer saw.
  price_list_name text not null,
  price_list_label text not null,
  -- True when an approved trade list priced the order (the buyer's trade access).
  trade boolean not null default false,
  subtotal bigint not null check (subtotal between 0 and 10000000000000),
  delivery_fee bigint not null default 0 check (delivery_fee between 0 and 100000000000),
  discount bigint not null default 0 check (discount >= 0 and discount <= subtotal),
  total bigint not null,
  currency char(3) not null,
  decline_reason text check (char_length(decline_reason) between 1 and 500),
  cancel_reason text check (char_length(cancel_reason) between 1 and 500),
  -- The anonymous analytics session that submitted it (no personal data).
  session_id uuid not null,
  submitted_at timestamptz not null default now(),
  confirmed_at timestamptz,
  completed_at timestamptz,
  declined_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, number),
  unique (business_id, id),
  check (business_id <> buyer_business_id),
  -- A business order keeps its source if the buying business is deleted later.
  check (source = 'business' or buyer_business_id is null),
  check (total = subtotal + delivery_fee - discount),
  check ((delivery_method = 'delivery') = (delivery_address is not null)),
  check ((status = 'declined') = (decline_reason is not null)),
  check ((status = 'cancelled') = (cancel_reason is not null))
);

create index orders_inbox_idx on orders (business_id, status, submitted_at desc);
create index orders_buyer_idx on orders (buyer_business_id, submitted_at desc)
  where buyer_business_id is not null;

create trigger orders_updated_at before update on orders
  for each row execute function app.touch_updated_at();

-- order_items -----------------------------------------------------------------------

create table order_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  order_id uuid not null,
  -- Kept for reports while the variant exists; the copies below are what counts.
  variant_id uuid,
  product_name text not null,
  variant_label text not null default '',
  sku text not null,
  unit_price bigint not null check (unit_price between 0 and 100000000000),
  quantity integer not null check (quantity between 1 and 100000),
  line_total bigint not null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (line_total = unit_price * quantity),
  foreign key (business_id, order_id) references orders (business_id, id) on delete cascade,
  foreign key (business_id, variant_id) references product_variants (business_id, id)
    on delete set null (variant_id)
);

create index order_items_order_idx on order_items (business_id, order_id, position);

create trigger order_items_updated_at before update on order_items
  for each row execute function app.touch_updated_at();

-- order_activity --------------------------------------------------------------------

create table order_activity (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  order_id uuid not null,
  -- Null for the buyer's own submission.
  actor_user_id uuid references users (id) on delete set null,
  kind text not null check (kind in (
    'created', 'edited', 'discount', 'note', 'confirmed', 'declined', 'completed',
    'cancelled', 'shared'
  )),
  details jsonb not null default '{}'
    check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 4096),
  created_at timestamptz not null default now(),
  foreign key (business_id, order_id) references orders (business_id, id) on delete cascade
);

create index order_activity_order_idx on order_activity (business_id, order_id, created_at);

-- Rules the database keeps ---------------------------------------------------------

-- Status moves (src/modules/orders/rules.ts holds the same table): pending ->
-- confirmed | declined; confirmed -> completed | cancelled. Amounts change only while
-- pending. The timestamps of each move are set here, never by the caller.
create or replace function app.check_order_change() returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if not (
      (old.status = 'pending' and new.status in ('confirmed', 'declined'))
      or (old.status = 'confirmed' and new.status in ('completed', 'cancelled'))
    ) then
      raise exception 'order cannot move from % to %', old.status, new.status
        using errcode = '23514';
    end if;
    case new.status
      when 'confirmed' then new.confirmed_at := now();
      when 'declined' then new.declined_at := now();
      when 'completed' then new.completed_at := now();
      when 'cancelled' then new.cancelled_at := now();
    end case;
  end if;
  if old.status <> 'pending' and (
    new.subtotal <> old.subtotal or new.discount <> old.discount or new.total <> old.total
  ) then
    raise exception 'only a pending order can be edited' using errcode = '23514';
  end if;
  -- A reason is given with its move and never rewritten afterwards.
  if new.status = old.status and (new.decline_reason, new.cancel_reason)
    is distinct from (old.decline_reason, old.cancel_reason) then
    raise exception 'a reason is set only with its status change' using errcode = '23514';
  end if;
  return new;
end
$$;

create trigger orders_check_change before update on orders
  for each row execute function app.check_order_change();

-- Each status move is recorded in the activity by the database, with who made it
-- and the reason, so the history always matches the order.
create or replace function app.record_order_status() returns trigger
  language plpgsql security definer
  set search_path = ''
as $$
begin
  insert into public.order_activity (business_id, order_id, actor_user_id, kind, details)
  values (
    new.business_id, new.id, app.current_user_id(), new.status,
    jsonb_strip_nulls(jsonb_build_object(
      'reason', case new.status when 'declined' then new.decline_reason
        when 'cancelled' then new.cancel_reason end
    ))
  );
  if new.status = 'confirmed' then
    -- A confirmed order counts once, in the session that submitted it.
    insert into public.analytics_events (business_id, session_id, kind)
    values (new.business_id, new.session_id, 'order_confirmed');
  end if;
  return null;
end
$$;

create trigger orders_record_status after update of status on orders
  for each row when (old.status is distinct from new.status)
  execute function app.record_order_status();

-- Lines change only while their order is pending. Definer, so the check sees the
-- order whatever the caller's settings.
create or replace function app.check_order_item_change() returns trigger
  language plpgsql security definer
  set search_path = ''
as $$
begin
  if exists (
    select 1 from public.orders o
    where o.business_id = old.business_id and o.id = old.order_id and o.status <> 'pending'
  ) then
    raise exception 'only a pending order can be edited' using errcode = '23514';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$$;

create trigger order_items_check_change before update or delete on order_items
  for each row execute function app.check_order_item_change();

-- At commit, an order's subtotal is the sum of its lines and it has at least one.
-- Deferred, so an edit can change lines and totals in any order in one transaction.
-- Definer: at commit of a submit no business is set, and the check must still see
-- the order and its lines.
create or replace function app.check_order_subtotal() returns trigger
  language plpgsql security definer
  set search_path = ''
as $$
declare
  target uuid;
  lines bigint;
  line_count integer;
  stored bigint;
begin
  if tg_table_name = 'orders' then
    target := new.id;
  elsif tg_op = 'DELETE' then
    target := old.order_id;
  else
    target := new.order_id;
  end if;
  select o.subtotal into stored from public.orders o where o.id = target;
  if not found then
    return null;
  end if;
  select coalesce(sum(i.line_total), 0), count(*) into lines, line_count
  from public.order_items i where i.order_id = target;
  if line_count = 0 or lines <> stored then
    raise exception 'order subtotal does not match its lines' using errcode = '23514';
  end if;
  return null;
end
$$;

create constraint trigger orders_subtotal after insert or update on orders
  deferrable initially deferred
  for each row execute function app.check_order_subtotal();
create constraint trigger order_items_subtotal after insert or update or delete on order_items
  deferrable initially deferred
  for each row execute function app.check_order_subtotal();

-- Row-level security ---------------------------------------------------------------
-- Members of the seller (owners and staff) work orders. Nobody inserts orders or
-- lines directly: app.submit_order is the only way in.

alter table orders enable row level security;
alter table orders force row level security;
alter table order_items enable row level security;
alter table order_items force row level security;
alter table order_activity enable row level security;
alter table order_activity force row level security;

create policy orders_member_select on orders for select to dealer_app
  using (business_id = (select app.current_business_id()));
create policy orders_member_update on orders for update to dealer_app
  using (business_id = (select app.current_business_id()))
  with check (business_id = (select app.current_business_id()));

create policy order_items_member_select on order_items for select to dealer_app
  using (business_id = (select app.current_business_id()));
create policy order_items_member_update on order_items for update to dealer_app
  using (business_id = (select app.current_business_id()))
  with check (business_id = (select app.current_business_id()));
create policy order_items_member_delete on order_items for delete to dealer_app
  using (business_id = (select app.current_business_id()));

create policy order_activity_member_select on order_activity for select to dealer_app
  using (business_id = (select app.current_business_id()));
-- Members write activity only as themselves, on their own business's orders, and
-- only the kinds that are not status moves or the submit (the database writes those).
create policy order_activity_member_insert on order_activity for insert to dealer_app
  with check (
    business_id = (select app.current_business_id())
    and actor_user_id = (select app.current_user_id())
    and kind in ('edited', 'discount', 'note', 'shared')
  );

-- Every column but session_id: joined with analytics events it would tie a named
-- customer to their visits (docs/rules/money.md, personal data).
grant select (id, business_id, buyer_business_id, buyer_user_id, number, number_prefix, token,
  status, source, customer_name, customer_phone, shop_name, delivery_method, delivery_address,
  note, store_name, price_list_name, price_list_label, trade, subtotal, delivery_fee, discount, total,
  currency, decline_reason, cancel_reason, submitted_at, confirmed_at, completed_at,
  declined_at, cancelled_at, created_at, updated_at) on orders to dealer_app;
grant select on order_items, order_activity to dealer_app;
grant update (status, subtotal, discount, total, decline_reason, cancel_reason)
  on orders to dealer_app;
grant update (quantity, line_total) on order_items to dealer_app;
grant delete on order_items to dealer_app;
grant insert (business_id, order_id, actor_user_id, kind, details)
  on order_activity to dealer_app;

do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on orders, order_items, order_activity from %I', api_role);
    end if;
  end loop;
end
$$;

-- Analytics -------------------------------------------------------------------------
-- New event kinds. add_to_cart and checkout_started come from the store beacon;
-- order_submitted and order_confirmed are written here, from the order itself.

-- The two checks from 0009 (Postgres named the second one).
alter table analytics_events
  drop constraint if exists analytics_events_kind_check,
  drop constraint if exists analytics_events_check;

alter table analytics_events
  add constraint analytics_events_kind_check check (kind in (
    'visit', 'product_view', 'add_to_cart', 'checkout_started', 'order_submitted',
    'order_confirmed'
  )),
  add constraint analytics_events_product_check
    check (kind in ('product_view', 'add_to_cart') or product_id is null);

-- Records one beacon event for the current store. The database picks the id and
-- the time; a product view or add to cart must name an active product of this store.
-- Returns false, without an error, when the store or product does not qualify.
create or replace function app.record_store_event(
  event_session uuid, event_kind text, event_product uuid
) returns boolean
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  declare
    store uuid := app.current_store_id();
  begin
    if store is null or event_session is null or event_kind is null
      or event_kind not in ('visit', 'product_view', 'add_to_cart', 'checkout_started') then
      return false;
    end if;
    if (event_kind in ('product_view', 'add_to_cart')) <> (event_product is not null) then
      return false;
    end if;
    if event_product is not null and not exists (
      select 1 from public.products p
      where p.business_id = store and p.id = event_product and p.status = 'active'
    ) then
      return false;
    end if;
    -- Cart and checkout events count only inside a visit this store already counted,
    -- so a made-up session id cannot add them.
    if event_kind in ('add_to_cart', 'checkout_started') and not exists (
      select 1 from public.analytics_events e
      where e.business_id = store and e.session_id = event_session and e.kind = 'visit'
        and e.occurred_at > now() - interval '1 day'
    ) then
      return false;
    end if;
    insert into public.analytics_events (business_id, session_id, kind, product_id)
      values (store, event_session, event_kind, event_product);
    return true;
  end
  $$;


-- Submitting -------------------------------------------------------------------------

-- The default order number prefix: the first two letters of the business name, in
-- capitals (orderPrefixFor in src/modules/orders/rules.ts does the same), or "OR".
create or replace function app.default_order_prefix(business_name text) returns text
  language sql immutable
  set search_path = ''
  as $$
    select case when char_length(letters) >= 2 then upper(left(letters, 2)) else 'OR' end
    from (select regexp_replace(coalesce(business_name, ''), '[^A-Za-z]', '', 'g') as letters) n
  $$;

-- A whole number of cents from a settings value, or null when absent or not one.
create or replace function app.settings_cents(value jsonb) returns bigint
  language sql immutable
  set search_path = ''
  as $$
    select case when jsonb_typeof(value) = 'number'
      and (value #>> '{}') ~ '^[0-9]{1,13}$' then (value #>> '{}')::bigint end
  $$;

-- Characters never allowed in a buyer's text: control characters (newlines are
-- allowed in the address and note) and the bidirectional overrides that can disguise
-- text in WhatsApp messages and exports.
create or replace function app.is_clean_text(value text, allow_newlines boolean) returns boolean
  language sql immutable
  set search_path = ''
  as $$
    select value is null or (
      value !~ (case when allow_newlines then '[\x01-\x09\x0B-\x1F\x7F]'
        else '[\x01-\x1F\x7F]' end)
      and value !~ '[\u202A-\u202E\u2066-\u2069]'
    )
  $$;

-- Creates an order from a cart. Called in a withUser transaction (signed in) or a
-- withGuest transaction (not signed in), never with a store or business set.
--   lines: [{"variantId": uuid, "quantity": int}, ...], 1 to 100, no repeats
--   details: {"name", "phone", "shopName", "method", "address", "note"}
--   expected_total: the total in cents the buyer reviewed
-- Returns one row whose outcome is
--   'created' (with the order's id, number, prefix, link token and total),
--   'changed' (a price, fee or rule changed since the review: nothing saved),
--   'unavailable' (a line's product is gone, hidden or out of stock),
--   'quantity' (a quantity breaks the minimum order or pack size),
--   'method' (the store does not offer that delivery method),
--   'limited' (a rate limit refused it), or
--   'refused' (no such active store, the caller's own store, or a buyer business the
--   caller is not a member of).
-- Malformed input raises 22023. The link token is made here, from the database's
-- strong random source, so no caller can choose or weaken it.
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
    coalesce(sum(x.unit_price * x.quantity), 0)
  into priced_count, all_available, all_quantities, sum_subtotal
  from jsonb_to_recordset(priced) as x (unit_price bigint, quantity integer, available boolean,
    quantity_ok boolean);

  if priced_count < jsonb_array_length(lines) or not all_available then
    return query select 'unavailable'::text, null::uuid, null::bigint, null::text, null::text,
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
    line_total, position
  )
  select seller.id, new_id, x.variant_id, x.product_name, x.variant_label, x.sku, x.unit_price,
    x.quantity, x.unit_price * x.quantity, x.position
  from jsonb_to_recordset(priced) as x (position integer, variant_id uuid, quantity integer,
    product_name text, variant_label text, sku text, unit_price bigint);

  insert into public.order_activity (business_id, order_id, actor_user_id, kind)
  values (seller.id, new_id, caller, 'created');
  insert into public.analytics_events (business_id, session_id, kind)
  values (seller.id, session, 'order_submitted');

  return query select 'created'::text, new_id, next_number, prefix, new_token,
    sum_subtotal + fee;
end
$$;

-- Buyer reads -----------------------------------------------------------------------

-- One order by its link token: buyer-safe fields and lines only. Never internal
-- notes, activity, other orders, the seller's list name or stock. Anyone with the
-- token may read it, signed in or not.
create or replace function app.order_by_token(order_token text) returns table (
  number bigint, number_prefix text, status text, store_name text, store_slug text,
  store_whatsapp text, store_time_zone text, customer_name text, customer_phone text, shop_name text,
  delivery_method text, delivery_address text, note text, price_list_label text,
  subtotal bigint, delivery_fee bigint, discount bigint, total bigint, currency text,
  decline_reason text, cancel_reason text, submitted_at timestamptz, confirmed_at timestamptz,
  completed_at timestamptz, declined_at timestamptz, cancelled_at timestamptz, lines jsonb
)
  language sql stable security definer
  set search_path = ''
  as $$
    select o.number, o.number_prefix, o.status, o.store_name, b.slug, b.whatsapp, b.time_zone,
      o.customer_name, o.customer_phone, o.shop_name, o.delivery_method, o.delivery_address,
      o.note, o.price_list_label, o.subtotal, o.delivery_fee, o.discount, o.total,
      o.currency::text, o.decline_reason, o.cancel_reason, o.submitted_at, o.confirmed_at,
      o.completed_at, o.declined_at, o.cancelled_at,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'productName', i.product_name, 'variantLabel', i.variant_label, 'sku', i.sku,
          'unitPrice', i.unit_price, 'quantity', i.quantity, 'lineTotal', i.line_total
        ) order by i.position, i.created_at)
        from public.order_items i where i.business_id = o.business_id and i.order_id = o.id
      ), '[]')
    from public.orders o
    join public.businesses b on b.id = o.business_id
    where order_token ~ '^[A-Za-z0-9_-]{43}$' and o.token = order_token
  $$;

-- How the current store takes orders, for its cart and checkout pages: the methods,
-- the delivery amounts and the WhatsApp message buyers send (null when not set),
-- never the rest of the settings. Read inside withStore.
create or replace function app.store_checkout() returns table (
  pickup boolean, delivery boolean, delivery_fee bigint, free_delivery_over bigint,
  message_template text
)
  language sql stable security definer
  set search_path = ''
  as $$
    -- The same reading as app.submit_order: pickup unless turned off, delivery only
    -- when turned on.
    select c -> 'pickup' is distinct from 'false'::jsonb, coalesce(c -> 'delivery' = 'true'::jsonb, false),
      coalesce(app.settings_cents(c -> 'deliveryFee'), 0),
      app.settings_cents(c -> 'freeDeliveryOver'),
      case when jsonb_typeof(c -> 'messageTemplate') = 'string'
        and char_length(c ->> 'messageTemplate') <= 500 then c ->> 'messageTemplate' end
    from public.businesses b,
      lateral (select coalesce(b.settings -> 'checkout', '{}'::jsonb) as c) settings
    where b.id = app.current_store_id()
  $$;

-- A page of the orders a buyer business placed, newest first, for its members only.
create or replace function app.my_purchases(buyer_id uuid, page_size integer, page_offset integer)
  returns table (
    token text, number bigint, number_prefix text, status text, store_name text,
    total bigint, currency text, submitted_at timestamptz, total_count bigint
  )
  language plpgsql stable security definer
  set search_path = ''
as $$
begin
  if page_size is null or page_offset is null
    or page_size not between 1 and 100 or page_offset not between 0 and 100000 then
    raise exception 'page out of range' using errcode = '22023';
  end if;
  if app.setting_business_id() is not null or not app.is_member_of(buyer_id) then
    return;
  end if;
  return query
    select o.token, o.number, o.number_prefix, o.status, o.store_name, o.total,
      o.currency::text, o.submitted_at, count(*) over ()
    from public.orders o
    where o.buyer_business_id = buyer_id
    order by o.submitted_at desc, o.id
    limit page_size offset page_offset;
end
$$;

-- Execute rights: the app role only. The API roles never reach the app schema.
do $$
declare
  fn text;
  api_role text;
begin
  foreach fn in array array[
    'app.submit_order(text, uuid, uuid, jsonb, jsonb, bigint)',
    'app.order_by_token(text)',
    'app.my_purchases(uuid, integer, integer)',
    'app.store_checkout()',
    'app.record_store_event(uuid, text, uuid)',
    'app.record_order_status()',
    'app.is_clean_text(text, boolean)',
    'app.check_order_change()',
    'app.check_order_item_change()',
    'app.check_order_subtotal()',
    'app.default_order_prefix(text)',
    'app.settings_cents(jsonb)'
  ] loop
    execute format('revoke execute on function %s from public', fn);
    foreach api_role in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = api_role) then
        execute format('revoke execute on function %s from %I', fn, api_role);
      end if;
    end loop;
  end loop;
  grant execute on function app.submit_order(text, uuid, uuid, jsonb, jsonb, bigint)
    to dealer_app;
  grant execute on function app.order_by_token(text) to dealer_app;
  grant execute on function app.my_purchases(uuid, integer, integer) to dealer_app;
  grant execute on function app.store_checkout() to dealer_app;
  grant execute on function app.record_store_event(uuid, text, uuid) to dealer_app;
end
$$;

-- The definer functions must run as a role that is not subject to row-level
-- security, or they would see only what the caller sees.
do $$
begin
  if exists (
    select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid in (
      'app.submit_order(text, uuid, uuid, jsonb, jsonb, bigint)'::regprocedure,
      'app.order_by_token(text)'::regprocedure,
      'app.my_purchases(uuid, integer, integer)'::regprocedure,
      'app.store_checkout()'::regprocedure,
      'app.record_order_status()'::regprocedure,
      'app.check_order_item_change()'::regprocedure,
      'app.check_order_subtotal()'::regprocedure
    ) and not (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
  end if;
end
$$;

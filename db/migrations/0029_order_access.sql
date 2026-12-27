-- 0029 Who an order link opens for (decision 0030; needs approval before it is applied to the
-- live database)
--
-- An order link shows a short view of the order. The full order and its bill open for the
-- buyer (signed in, on a recognised browser, or after entering the order's WhatsApp number)
-- and for the seller's team. The functions here decide that and leave out what the caller may
-- not see, so a page can never show it by mistake. A member of the seller can also replace an
-- order's link.
--
-- This adds one empty table and new functions, allows one more kind of activity, and redefines
-- two functions with the same inputs and outputs. No order changes, and the app from before
-- this release keeps working.

-- Give up rather than hold up checkouts while waiting for a lock.
set local lock_timeout = '5s';

-- One row per browser that may open an order in full. The browser keeps a random secret; only
-- its SHA-256 hash is stored, so a row read from the database opens nothing.
create table order_access (
  business_id uuid not null references businesses (id) on delete cascade,
  order_id uuid not null,
  secret_hash text not null check (secret_hash ~ '^[0-9a-f]{64}$'),
  -- 'order': it placed the order. 'number': the order's WhatsApp number was entered in it.
  granted_by text not null check (granted_by in ('order', 'number')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (business_id, order_id, secret_hash),
  foreign key (business_id, order_id) references orders (business_id, id) on delete cascade
);

-- No policies and no grants: only the definer functions below touch it.
alter table order_access enable row level security;
alter table order_access force row level security;
revoke all on order_access from public;

alter table order_activity drop constraint order_activity_kind_check;
alter table order_activity add constraint order_activity_kind_check check (kind in (
  'created', 'edited', 'discount', 'note', 'confirmed', 'declined', 'completed',
  'cancelled', 'shared', 'bill', 'payment', 'payment_voided', 'customer_deleted',
  'link_replaced'
));

-- Internal --------------------------------------------------------------------------

-- As whom the caller may open an order in full: 'seller', 'buyer' or null (not at all).
-- Only active businesses count, as in app.is_member_of: while the seller is suspended its team
-- gets null and the buyer keeps access. An order for a business opens only for that business's
-- members, never by a browser's secret. One whose customer was deleted opens only for the seller.
create or replace function app.order_viewer(target_order uuid, browser_hash text) returns text
  language sql stable security definer
  set search_path = ''
  as $$
    select case
      when app.is_member_of(o.business_id) then 'seller'
      when o.customer_phone = '' then null
      when o.source = 'business' then
        case when app.is_member_of(o.buyer_business_id) then 'buyer' end
      when o.buyer_user_id = app.current_user_id() then 'buyer'
      when exists (
        select 1 from public.order_access a
        where a.business_id = o.business_id and a.order_id = o.id
          and a.secret_hash = browser_hash and a.expires_at > now()
      ) then 'buyer'
    end
    from public.orders o where o.id = target_order
  $$;

-- Lets one browser open an order. Refuses (false) when the link is no longer this one, and for
-- orders that a browser's secret never opens. An order keeps 10 browsers:
-- the one that ordered, then the newest.
create or replace function app.recognise_browser(
  current_token text, browser_hash text, how text, lasts interval
) returns boolean
  language plpgsql volatile security definer
  set search_path = ''
as $$
declare
  target record;
begin
  if browser_hash is null or browser_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'not a browser hash' using errcode = '22023';
  end if;
  -- The lock makes this and replacing the link or deleting the customer wait for each other.
  select o.id, o.business_id into target from public.orders o
  where o.token = current_token and o.source = 'guest' and o.customer_phone <> ''
  for no key update;
  if not found then
    return false;
  end if;
  insert into public.order_access (business_id, order_id, secret_hash, granted_by, expires_at)
  values (target.business_id, target.id, browser_hash, how, now() + lasts)
  on conflict (business_id, order_id, secret_hash) do nothing;
  delete from public.order_access a
  where a.business_id = target.business_id and a.order_id = target.id and (
    a.expires_at <= now()
    or a.secret_hash in (
      select n.secret_hash from public.order_access n
      where n.business_id = target.business_id and n.order_id = target.id
      order by (n.secret_hash = browser_hash) desc, (n.granted_by = 'order') desc,
        n.created_at desc, n.secret_hash
      offset 10
    )
  );
  return true;
end
$$;

-- Buyer reads -----------------------------------------------------------------------

-- One order by its link, for anyone. Called in a withUser or withGuest transaction.
--   viewer: 'seller' or 'buyer' (the full order), or null (a short view: what may not be
--     seen is null). No row at all for an unknown link.
--   way_in: how someone with the short view can open it: 'number' (the order's WhatsApp
--     number), 'sign_in' (it was placed for a business) or null (only the seller can).
--   shown: false while the seller is suspended and the viewer is null. Then only way_in is
--     filled in.
--   amounts_shown: false when prices, totals, the price list and the delivery method are left
--     out. The short view has them only for an order at Retail prices without a discount.
--   order_id: for the seller only, to open it in their workspace.
-- Never the seller's internal notes, activity, own name for the list, or stock.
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

-- The bill for an order link, only for someone who may open the order in full; otherwise no
-- row, whether or not there is a bill. The same fields as app.bill_by_token (0019), with the
-- order's number.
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
          'unitPrice', i.unit_price, 'quantity', i.quantity, 'lineTotal', i.line_total
        ) order by i.position)
        from public.bill_items i where i.business_id = bl.business_id and i.bill_id = bl.id
      ), '[]')
    from public.orders o
    join public.bills bl on bl.business_id = o.business_id and bl.order_id = o.id
    join public.businesses b on b.id = o.business_id
    where order_token ~ '^[A-Za-z0-9_-]{43}$' and o.token = order_token
      and app.order_viewer(o.id, browser_hash) is not null
  $$;

-- Opens an order for one browser when `phone` (digits, as stored) is the order's WhatsApp
-- number. Returns
--   'opened' (the browser with this hash may open it for 7 days),
--   'wrong', 'limited' (over 5 tries an hour or 15 a day for this link),
--   'refused' (an order this never opens) or 'unknown' (no such link).
-- Each try is counted before the numbers are compared, so tries sent together cannot slip
-- through. The counter holds a hash of the link and never the phone number.
create or replace function app.check_order_number(
  order_token text, phone text, browser_hash text
) returns text
  language plpgsql volatile security definer
  set search_path = ''
as $$
declare
  target record;
  counter text;
begin
  if phone is null or phone !~ '^[0-9]{9,15}$'
    or browser_hash is null or browser_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'not a number check' using errcode = '22023';
  end if;
  select o.source, o.customer_phone into target from public.orders o
  where order_token ~ '^[A-Za-z0-9_-]{43}$' and o.token = order_token;
  if not found then
    return 'unknown';
  end if;
  if target.source <> 'guest' or target.customer_phone = '' then
    return 'refused';
  end if;
  counter := encode(sha256(convert_to(order_token, 'UTF8')), 'hex');
  if not app.hit_rate_limit('order-number:hour:' || counter, 5, 3600) then
    return 'limited';
  end if;
  if not app.hit_rate_limit('order-number:day:' || counter, 15, 86400) then
    return 'limited';
  end if;
  if target.customer_phone <> phone then
    return 'wrong';
  end if;
  -- False when the link was replaced, or the customer deleted, a moment ago.
  if not app.recognise_browser(order_token, browser_hash, 'number', interval '7 days') then
    return 'unknown';
  end if;
  return 'opened';
end
$$;

-- The seller ------------------------------------------------------------------------

-- Gives an order of the current business a new link and returns it, or null when it is not
-- this business's order. The old link stops at once and every recognised browser is forgotten.
-- The activity records who and when, never the link.
create or replace function app.replace_order_link(target_order uuid) returns text
  language plpgsql volatile security definer
  set search_path = ''
as $$
declare
  biz uuid := app.current_business_id();
  new_token text;
begin
  if biz is null then
    raise exception 'not a member of this business' using errcode = '42501';
  end if;
  -- As in app.submit_order (0017): 244 random bits from the strong source.
  new_token := translate(rtrim(encode(decode(
    replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
    'hex'), 'base64'), '='), '+/', '-_');
  update public.orders o set token = new_token where o.business_id = biz and o.id = target_order;
  if not found then
    return null;
  end if;
  delete from public.order_access a where a.business_id = biz and a.order_id = target_order;
  insert into public.order_activity (business_id, order_id, actor_user_id, kind)
  values (biz, target_order, app.current_user_id(), 'link_replaced');
  return new_token;
end
$$;

-- As in 0022, and forgets the browsers that could open these orders.
create or replace function app.delete_guest_order_details(phone text) returns integer
  language plpgsql volatile security definer
  set search_path = ''
as $$
declare
  biz uuid := app.current_business_id();
  changed integer;
begin
  if biz is null or not app.is_current_owner() then
    raise exception 'not an owner of this business' using errcode = '42501';
  end if;
  if phone is null or phone !~ '^[0-9]{9,15}$' then
    raise exception 'not a phone number' using errcode = '22023';
  end if;
  with cleared as (
    update public.orders o
    set customer_name = 'Deleted customer', customer_phone = '', shop_name = null,
      delivery_address = null, note = null, buyer_user_id = null
    where o.business_id = biz and o.source = 'guest' and o.customer_phone = phone
    returning o.id
  ), unlinked as (
    -- A guest who was signed in is also named as who placed the order.
    update public.order_activity a set actor_user_id = null
    from cleared c
    where a.business_id = biz and a.order_id = c.id and a.kind = 'created'
  ), forgotten as (
    delete from public.order_access a using cleared c
    where a.business_id = biz and a.order_id = c.id
  )
  insert into public.order_activity (business_id, order_id, actor_user_id, kind)
  select biz, c.id, app.current_user_id(), 'customer_deleted' from cleared c;
  get diagnostics changed = row_count;
  return changed;
end
$$;

-- Checkout --------------------------------------------------------------------------

-- Recognises the browser of a checkout that saved or found an order. An order placed while
-- signed in opens for that person instead, so its browser is not kept.
create or replace function app.recognise_buyer(current_token text, browser_hash text)
  returns boolean
  language plpgsql volatile security definer
  set search_path = ''
as $$
begin
  if current_token is null or browser_hash is null or exists (
    select 1 from public.orders o where o.token = current_token and o.buyer_user_id is not null
  ) then
    return false;
  end if;
  return app.recognise_browser(current_token, browser_hash, 'order', interval '90 days');
end
$$;

-- As in 0028, except that once the seller replaced the order's link, order_token is null: the
-- buyer hears that the order was saved, and the new link comes only from the seller.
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

-- app.find_submission for a checkout whose browser should open the order: a saved guest order
-- is recognised in the browser with this hash for 90 days. order_recognised says whether it
-- was (false for an order placed while signed in, and once the link was replaced).
create or replace function app.find_submission(
  store_slug text, submission uuid, buyer_id uuid, lines jsonb, details jsonb, browser_hash text
) returns table (
  outcome text, order_id uuid, order_number bigint, order_prefix text, order_token text,
  order_total bigint, order_lines integer, order_same boolean, order_recognised boolean
)
  language plpgsql volatile security definer
  set search_path = ''
as $$
declare
  found_order record;
begin
  select * into found_order
  from app.find_submission(store_slug, submission, buyer_id, lines, details);
  return query select found_order.outcome, found_order.order_id, found_order.order_number,
    found_order.order_prefix, found_order.order_token, found_order.order_total,
    found_order.order_lines, found_order.order_same,
    app.recognise_buyer(found_order.order_token, browser_hash);
end
$$;

-- app.submit_order (0028) for a checkout whose browser should open the order, in the same
-- transaction as the order itself.
create or replace function app.submit_order(
  store_slug text, buyer_id uuid, session uuid, lines jsonb, details jsonb,
  expected_total bigint, submission uuid, browser_hash text
) returns table (
  outcome text, order_id uuid, order_number bigint, order_prefix text, order_token text,
  order_total bigint, order_lines integer, order_same boolean, order_recognised boolean
)
  language plpgsql volatile security definer
  set search_path = ''
as $$
declare
  made record;
begin
  select * into made from app.submit_order(
    store_slug, buyer_id, session, lines, details, expected_total, submission);
  return query select made.outcome, made.order_id, made.order_number, made.order_prefix,
    made.order_token, made.order_total, made.order_lines, made.order_same,
    app.recognise_buyer(made.order_token, browser_hash);
end
$$;

-- Execute rights: the app role only, and nobody for the internal ones. The API roles never
-- reach the app schema.
do $$
declare
  fn text;
  api_role text;
  internal constant text[] := array[
    'app.order_viewer(uuid, text)',
    'app.recognise_browser(text, text, text, interval)',
    'app.recognise_buyer(text, text)'
  ];
begin
  foreach fn in array internal || array[
    'app.open_order(text, text)',
    'app.open_order_bill(text, text)',
    'app.check_order_number(text, text, text)',
    'app.replace_order_link(uuid)',
    'app.delete_guest_order_details(text)',
    'app.find_submission(text, uuid, uuid, jsonb, jsonb)',
    'app.find_submission(text, uuid, uuid, jsonb, jsonb, text)',
    'app.submit_order(text, uuid, uuid, jsonb, jsonb, bigint, uuid, text)'
  ] loop
    execute format('revoke execute on function %s from public', fn);
    foreach api_role in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = api_role) then
        execute format('revoke execute on function %s from %I', fn, api_role);
      end if;
    end loop;
    if fn <> all (internal) then
      execute format('grant execute on function %s to dealer_app', fn);
    end if;
    -- They reach tables with forced row-level security (as in 0017).
    if exists (
      select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
      where p.oid = fn::regprocedure and not (r.rolsuper or r.rolbypassrls)
    ) then
      raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
    end if;
  end loop;
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on order_access from %I', api_role);
    end if;
  end loop;
end
$$;

-- 0028 A checkout sent again finds its first order (decision 0028; needs approval before it is
-- applied to the live database)
--
-- When the answer to a checkout is lost on the way back, the buyer cannot tell whether the order
-- was saved, and sending again used to save a second one. The browser now makes a random id for
-- each checkout. It is saved with the order, and the same id at the same store gives back that
-- order instead of a new one. Orders are never matched by what is in them.
--
-- This adds one empty column, one index and two functions. The six-input app.submit_order does
-- not change, so the app from before this release keeps taking orders.

-- Give up rather than hold up checkouts while waiting for a lock.
set local lock_timeout = '5s';

-- Not granted to dealer_app, as with session_id: whoever holds the id can ask for the order link.
alter table orders add column submission_id uuid;
create unique index orders_submission_idx on orders (business_id, submission_id)
  where submission_id is not null;

-- What became of a checkout. Called in a withUser or withGuest transaction, never with a
-- business set. Returns one row whose outcome is
--   'saved' (with the order as it is now),
--   'used' (an order has this id, but it is over 24 hours old, someone else placed it or its
--     customer was deleted: nothing else is told),
--   'none' (no order has it), or
--   'refused' (no such active store).
-- order_same says whether the order holds these lines and, when given, these details, for this
-- buyer business; the page uses it to tell the buyer about an order saved before their changes.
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
  return query select 'saved'::text, found_order.id, found_order.number,
    found_order.number_prefix, found_order.token, found_order.total, line_count, same;
end
$$;

-- Saves a checkout once. The first call with an id saves the order through the six-input
-- app.submit_order (0017), which prices and checks it, and records the id in the same
-- transaction; its outcomes are the same. A later call saves nothing and gives 'saved' or 'used'
-- as app.find_submission does, whatever changed at the store since. Without an id (a page
-- opened before this release) every call is a new order.
create or replace function app.submit_order(
  store_slug text, buyer_id uuid, session uuid, lines jsonb, details jsonb,
  expected_total bigint, submission uuid
) returns table (
  outcome text, order_id uuid, order_number bigint, order_prefix text, order_token text,
  order_total bigint, order_lines integer, order_same boolean
)
  language plpgsql volatile security definer
  set search_path = ''
as $$
declare
  earlier record;
  made record;
begin
  if submission is not null then
    -- Holds the id's lock to the end of this transaction, so the same id never saves twice.
    select * into earlier
    from app.find_submission(store_slug, submission, buyer_id, lines, details);
    if earlier.outcome <> 'none' then
      return query select earlier.outcome, earlier.order_id, earlier.order_number,
        earlier.order_prefix, earlier.order_token, earlier.order_total, earlier.order_lines,
        earlier.order_same;
      return;
    end if;
  end if;
  select * into made
  from app.submit_order(store_slug, buyer_id, session, lines, details, expected_total);
  if made.outcome = 'created' and submission is not null then
    update public.orders o set submission_id = submission where o.id = made.order_id;
  end if;
  return query select made.outcome, made.order_id, made.order_number, made.order_prefix,
    made.order_token, made.order_total,
    case when made.outcome = 'created' then jsonb_array_length(lines) end, null::boolean;
end
$$;

-- Execute rights: the app role only. The API roles never reach the app schema.
do $$
declare
  fn text;
  api_role text;
begin
  foreach fn in array array[
    'app.find_submission(text, uuid, uuid, jsonb, jsonb)',
    'app.submit_order(text, uuid, uuid, jsonb, jsonb, bigint, uuid)'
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

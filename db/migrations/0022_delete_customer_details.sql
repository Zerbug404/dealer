-- 0022 Deleting a guest customer's details (docs/specs/M6-launch.md, ticket 7; needs
-- approval for dealer-dev)
--
-- An owner can remove one guest from their business's records: every guest order with
-- that WhatsApp number, and its bill, keeps its number, lines, totals and payments but
-- no longer says who the customer was (docs/rules/money.md, personal data). Only the
-- two functions below can do it. Orders placed for a buying business are not touched.

-- Give up rather than hold up checkouts behind a long transaction.
set local lock_timeout = '5s';

-- A deleted customer has no phone and no delivery address. An empty phone is what
-- marks the order; app.submit_order still refuses one.
alter table orders
  drop constraint orders_customer_phone_check,
  drop constraint orders_check4;
alter table orders
  add constraint orders_customer_phone_check check (customer_phone ~ '^([0-9]{9,15})?$'),
  add constraint orders_delivery_address_method_check check (
    (delivery_method = 'delivery') = (delivery_address is not null)
    or (customer_phone = '' and delivery_address is null)
  ),
  add constraint orders_deleted_customer_check check (
    customer_phone <> '' or (source = 'guest' and customer_name = 'Deleted customer'
      and shop_name is null and delivery_address is null and note is null
      and buyer_user_id is null)
  );

alter table order_activity drop constraint order_activity_kind_check;
alter table order_activity add constraint order_activity_kind_check check (kind in (
  'created', 'edited', 'discount', 'note', 'confirmed', 'declined', 'completed',
  'cancelled', 'shared', 'bill', 'payment', 'payment_voided', 'customer_deleted'
));

-- As in 0019, with one more change allowed after issue: the buyer's details may be
-- replaced by "Deleted customer", never by anything else.
create or replace function app.keep_bill() returns trigger
  language plpgsql
  set search_path = ''
as $$
declare
  changing text[] := array['paid_total', 'payment_status', 'voided_at', 'updated_at'];
begin
  if tg_op = 'DELETE' then
    raise exception 'bills are never deleted' using errcode = '23514';
  end if;
  if tg_table_name = 'bill_items' then
    raise exception 'a bill does not change after issue' using errcode = '23514';
  end if;
  if new.buyer = '{"name": "Deleted customer"}'::jsonb then
    changing := changing || 'buyer'::text;
  end if;
  if (to_jsonb(new) - changing) <> (to_jsonb(old) - changing)
    or (old.voided_at is not null and new.voided_at is distinct from old.voided_at) then
    raise exception 'a bill does not change after issue' using errcode = '23514';
  end if;
  return new;
end
$$;

-- Both functions take the business from the session, never from a parameter, and
-- refuse anyone who is not its owner. Call them in one transaction, orders first: that
-- waits for a bill being issued from one of the orders, so the bill is cleared too.

-- Clears the customer on the current business's guest orders with this phone number
-- (digits only, as stored) and records it. An order still being submitted at that moment
-- keeps its details until this runs again. Returns how many orders changed.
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
  )
  insert into public.order_activity (business_id, order_id, actor_user_id, kind)
  select biz, c.id, app.current_user_id(), 'customer_deleted' from cleared c;
  get diagnostics changed = row_count;
  return changed;
end
$$;

-- Clears the buyer on the bills of the current business's guest orders with this
-- phone number. Returns how many bills changed.
create or replace function app.delete_guest_bill_details(phone text) returns integer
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
  update public.bills b set buyer = '{"name": "Deleted customer"}'
  from public.orders o
  where b.business_id = biz and b.buyer ->> 'phone' = phone
    and o.business_id = b.business_id and o.id = b.order_id and o.source = 'guest';
  get diagnostics changed = row_count;
  return changed;
end
$$;

-- Execute rights: the app role only. The API roles never reach the app schema.
do $$
declare
  fn text;
  api_role text;
begin
  foreach fn in array array[
    'app.delete_guest_order_details(text)', 'app.delete_guest_bill_details(text)'
  ] loop
    execute format('revoke execute on function %s from public', fn);
    foreach api_role in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = api_role) then
        execute format('revoke execute on function %s from %I', fn, api_role);
      end if;
    end loop;
    execute format('grant execute on function %s to dealer_app', fn);
    -- They change tables with forced row-level security (as in 0019).
    if exists (
      select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
      where p.oid = fn::regprocedure and not (r.rolsuper or r.rolbypassrls)
    ) then
      raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
    end if;
  end loop;
end
$$;

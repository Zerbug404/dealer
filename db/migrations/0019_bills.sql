-- M5 ticket 1: bills and payments (docs/specs/M5-billing.md, decision 0012).
--
-- A bill is issued only by app.issue_bill, from a confirmed or completed order, and
-- copies everything it shows at that moment: the seller and buyer details, the
-- lines, the VAT rate and every total. Nothing changes a bill afterwards, except
-- that cancelling its order voids it and payments move its paid total. Bills, lines
-- and payments are never deleted; a payment recorded by mistake is voided.

-- bills -----------------------------------------------------------------------------

create table bills (
  id uuid primary key default gen_random_uuid(),
  -- Restrict: bills are never hard-deleted (docs/rules/money.md).
  business_id uuid not null references businesses (id) on delete restrict,
  order_id uuid not null,
  -- The order's number as the buyer knows it, copied so lists and searches of bills
  -- never read the orders table.
  order_number bigint not null check (order_number >= 1),
  order_prefix text not null check (order_prefix ~ '^[A-Z]{2,6}$'),
  number bigint not null check (number >= 1),
  -- The business's order prefix when the bill was issued.
  number_prefix text not null check (number_prefix ~ '^[A-Z]{2,6}$'),
  -- What the business calls its bills, at issue: shown as the document's title.
  label text not null check (label in ('bill', 'invoice')),
  issued_at timestamptz not null default now(),
  issued_by uuid references users (id) on delete set null,
  -- Snapshots: legal name, trading name, address, phone, VAT number (seller);
  -- name, shop, phone, delivery address (buyer).
  seller jsonb not null
    check (jsonb_typeof(seller) = 'object' and pg_column_size(seller) <= 4096),
  buyer jsonb not null
    check (jsonb_typeof(buyer) = 'object' and pg_column_size(buyer) <= 4096),
  footer text check (char_length(footer) between 1 and 500),
  currency char(3) not null,
  -- 0 when VAT was off at issue; 1,800 is 18 %.
  vat_rate_bp integer not null default 0 check (vat_rate_bp between 0 and 10000),
  subtotal bigint not null check (subtotal between 0 and 10000000000000),
  discount bigint not null check (discount >= 0 and discount <= subtotal),
  delivery_fee bigint not null check (delivery_fee between 0 and 100000000000),
  vat bigint not null,
  total bigint not null,
  -- The sum of the bill's payments that are not void, kept by app.apply_payment.
  paid_total bigint not null default 0,
  payment_status text not null generated always as (
    case when paid_total >= total then 'paid' when paid_total = 0 then 'unpaid'
      else 'part_paid' end
  ) stored,
  -- Set when the order is cancelled; the number stays taken.
  voided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, number),
  -- One bill per order.
  unique (business_id, order_id),
  unique (business_id, id),
  foreign key (business_id, order_id) references orders (business_id, id) on delete restrict,
  -- VAT is added on top of the taxable amount, rounded half up once (src/modules/billing/rules.ts).
  check (vat = ((subtotal - discount + delivery_fee) * vat_rate_bp + 5000) / 10000),
  check (total = subtotal - discount + delivery_fee + vat),
  check (paid_total between 0 and total)
);

create index bills_list_idx on bills (business_id, payment_status, issued_at desc);

create trigger bills_updated_at before update on bills
  for each row execute function app.touch_updated_at();

-- bill_items ------------------------------------------------------------------------

create table bill_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete restrict,
  bill_id uuid not null,
  position integer not null,
  product_name text not null,
  variant_label text not null default '',
  sku text not null,
  unit_price bigint not null check (unit_price between 0 and 100000000000),
  quantity integer not null check (quantity between 1 and 100000),
  line_total bigint not null,
  created_at timestamptz not null default now(),
  check (line_total = unit_price * quantity),
  unique (business_id, bill_id, position),
  foreign key (business_id, bill_id) references bills (business_id, id) on delete restrict
);

-- payments --------------------------------------------------------------------------

create table payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete restrict,
  bill_id uuid not null,
  amount bigint not null check (amount between 1 and 10000000000000),
  method text not null check (method in ('cash', 'bank_transfer', 'card', 'other')),
  paid_on date not null,
  reference text check (char_length(reference) between 1 and 120
    and app.is_clean_text(reference, false)),
  recorded_by uuid references users (id) on delete set null,
  voided_at timestamptz,
  voided_by uuid references users (id) on delete set null,
  void_reason text check (char_length(void_reason) between 1 and 500
    and app.is_clean_text(void_reason, true)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((voided_at is null) = (void_reason is null)),
  foreign key (business_id, bill_id) references bills (business_id, id) on delete restrict
);

create index payments_bill_idx on payments (business_id, bill_id, created_at);

create trigger payments_updated_at before update on payments
  for each row execute function app.touch_updated_at();

-- Rules the database keeps ---------------------------------------------------------

-- A payment is checked against its bill under the bill's row lock, so two people
-- recording at once can never take it past the total. The only change to a payment
-- is voiding it once, with a reason. Who and when are set here, never by the caller.
-- Definer, so the bill is seen and updated whatever the caller's grants.
create or replace function app.check_payment() returns trigger
  language plpgsql security definer
  set search_path = ''
as $$
declare
  bill record;
begin
  -- Before anything is read: row-level security checks the new row only after this
  -- trigger, so without this a member of another business could probe a bill.
  if new.business_id is distinct from app.current_business_id() then
    raise exception 'not a member of this business' using errcode = '42501';
  end if;
  select b.total, b.paid_total, b.voided_at into bill from public.bills b
  where b.business_id = new.business_id and b.id = new.bill_id
  for update;
  if not found then
    raise exception 'bill not found' using errcode = 'P0002';
  end if;

  if tg_op = 'INSERT' then
    if bill.voided_at is not null then
      raise exception 'a void bill takes no payments' using errcode = '23514';
    end if;
    if bill.paid_total + new.amount > bill.total then
      raise exception 'payment is more than the balance' using errcode = '23514';
    end if;
    if new.paid_on > current_date + 1 or new.paid_on < date '2000-01-01' then
      raise exception 'payment date out of range' using errcode = '23514';
    end if;
    new.recorded_by := app.current_user_id();
    new.voided_at := null;
    new.voided_by := null;
    new.void_reason := null;
    new.created_at := now();
    return new;
  end if;

  -- UPDATE: voiding is the only change.
  if old.voided_at is not null or new.void_reason is null
    or (to_jsonb(new) - 'voided_at' - 'voided_by' - 'void_reason' - 'updated_at')
      <> (to_jsonb(old) - 'voided_at' - 'voided_by' - 'void_reason' - 'updated_at') then
    raise exception 'a payment can only be voided, once' using errcode = '23514';
  end if;
  new.voided_at := now();
  new.voided_by := app.current_user_id();
  return new;
end
$$;

create trigger payments_check before insert or update on payments
  for each row execute function app.check_payment();

-- Moves the bill's paid total and records the payment or void in the order's
-- activity, in the same transaction.
create or replace function app.apply_payment() returns trigger
  language plpgsql security definer
  set search_path = ''
as $$
declare
  target_order uuid;
begin
  update public.bills b
  set paid_total = b.paid_total + case when tg_op = 'INSERT' then new.amount else -new.amount end
  where b.business_id = new.business_id and b.id = new.bill_id
  returning b.order_id into target_order;

  insert into public.order_activity (business_id, order_id, actor_user_id, kind, details)
  values (
    new.business_id, target_order, app.current_user_id(),
    case when tg_op = 'INSERT' then 'payment' else 'payment_voided' end,
    jsonb_strip_nulls(jsonb_build_object(
      'amount', new.amount, 'method', new.method,
      'reason', case when tg_op = 'UPDATE' then new.void_reason end
    ))
  );
  return null;
end
$$;

create trigger payments_apply_insert after insert on payments
  for each row execute function app.apply_payment();
-- Not "update of voided_at": check_payment sets voided_at, so a void that names only
-- the reason must still move the total.
create trigger payments_apply_void after update on payments
  for each row when (old.voided_at is null and new.voided_at is not null)
  execute function app.apply_payment();

-- A bill never changes after issue, whoever connects: only its paid total moves, and
-- it can be voided once. Bills and their lines are never deleted.
create or replace function app.keep_bill() returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'bills are never deleted' using errcode = '23514';
  end if;
  if tg_table_name = 'bill_items' then
    raise exception 'a bill does not change after issue' using errcode = '23514';
  end if;
  if (to_jsonb(new) - 'paid_total' - 'payment_status' - 'voided_at' - 'updated_at')
      <> (to_jsonb(old) - 'paid_total' - 'payment_status' - 'voided_at' - 'updated_at')
    or (old.voided_at is not null and new.voided_at is distinct from old.voided_at) then
    raise exception 'a bill does not change after issue' using errcode = '23514';
  end if;
  return new;
end
$$;

create trigger bills_keep before update or delete on bills
  for each row execute function app.keep_bill();
create trigger bill_items_keep before update or delete on bill_items
  for each row execute function app.keep_bill();

-- Cancelling an order voids its bill. The number stays taken, so numbers never skip.
create or replace function app.void_order_bill() returns trigger
  language plpgsql security definer
  set search_path = ''
as $$
begin
  update public.bills b set voided_at = now()
  where b.business_id = new.business_id and b.order_id = new.id and b.voided_at is null;
  return null;
end
$$;

create trigger orders_void_bill after update of status on orders
  for each row when (new.status = 'cancelled' and old.status is distinct from new.status)
  execute function app.void_order_bill();

-- Activity kinds for bills and payments, written only by the database.
alter table order_activity drop constraint if exists order_activity_kind_check;
alter table order_activity add constraint order_activity_kind_check check (kind in (
  'created', 'edited', 'discount', 'note', 'confirmed', 'declined', 'completed',
  'cancelled', 'shared', 'bill', 'payment', 'payment_voided'
));

-- Issuing ---------------------------------------------------------------------------

-- Issues the bill for one of the current business's confirmed or completed orders
-- and returns its id and number. Inside withBusiness: the caller must be a member
-- (app.current_business_id() is null otherwise). The business row lock orders
-- concurrent issues, and a rolled-back issue gives its number back.
-- Refusals: 42501 not a member, P0002 no such order, 23514 wrong status,
-- 23505 already billed.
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
    line_total
  )
  select biz, new_id, (row_number() over (order by i.position, i.created_at, i.id))::integer,
    i.product_name, i.variant_label, i.sku, i.unit_price, i.quantity, i.line_total
  from public.order_items i
  where i.business_id = biz and i.order_id = ord.id;

  insert into public.order_activity (business_id, order_id, actor_user_id, kind, details)
  values (biz, ord.id, app.current_user_id(), 'bill',
    jsonb_build_object('number', next_number, 'prefix', prefix));

  return query select new_id, next_number, prefix;
end
$$;

-- The bill for an order link, for the buyer: buyer-safe fields, lines and payment
-- status only. Never payment references, void reasons or who recorded them. Anyone
-- with the token may read it, as with app.order_by_token.
create or replace function app.bill_by_token(order_token text) returns table (
  number bigint, number_prefix text, label text, issued_at timestamptz, seller jsonb,
  buyer jsonb, footer text, currency text, vat_rate_bp integer, subtotal bigint,
  discount bigint, delivery_fee bigint, vat bigint, total bigint, paid_total bigint,
  payment_status text, voided_at timestamptz, store_time_zone text, lines jsonb
)
  language sql stable security definer
  set search_path = ''
  as $$
    select bl.number, bl.number_prefix, bl.label, bl.issued_at, bl.seller, bl.buyer, bl.footer,
      bl.currency::text, bl.vat_rate_bp, bl.subtotal, bl.discount, bl.delivery_fee, bl.vat,
      bl.total, bl.paid_total, bl.payment_status, bl.voided_at, b.time_zone,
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
  $$;

-- Row-level security ---------------------------------------------------------------
-- Members of the business (owners and staff) read bills and lines, and record and
-- void payments. Bills and lines are written only by app.issue_bill.

alter table bills enable row level security;
alter table bills force row level security;
alter table bill_items enable row level security;
alter table bill_items force row level security;
alter table payments enable row level security;
alter table payments force row level security;

create policy bills_member_select on bills for select to dealer_app
  using (business_id = (select app.current_business_id()));
create policy bill_items_member_select on bill_items for select to dealer_app
  using (business_id = (select app.current_business_id()));
create policy payments_member_select on payments for select to dealer_app
  using (business_id = (select app.current_business_id()));
create policy payments_member_insert on payments for insert to dealer_app
  with check (business_id = (select app.current_business_id()));
create policy payments_member_update on payments for update to dealer_app
  using (business_id = (select app.current_business_id()))
  with check (business_id = (select app.current_business_id()));

grant select on bills, bill_items, payments to dealer_app;
grant insert (business_id, bill_id, amount, method, paid_on, reference) on payments to dealer_app;
grant update (voided_at, void_reason) on payments to dealer_app;

do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on bills, bill_items, payments from %I', api_role);
    end if;
  end loop;
end
$$;

-- Analytics -------------------------------------------------------------------------
-- Range counts by kind for the Overview and Analytics (decision 0012).
create index analytics_events_kind_time_idx on analytics_events (business_id, kind, occurred_at);

-- Execute rights: the app role only. The API roles never reach the app schema.
do $$
declare
  fn text;
  api_role text;
begin
  foreach fn in array array[
    'app.issue_bill(uuid)',
    'app.bill_by_token(text)',
    'app.check_payment()',
    'app.apply_payment()',
    'app.void_order_bill()',
    'app.keep_bill()'
  ] loop
    execute format('revoke execute on function %s from public', fn);
    foreach api_role in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = api_role) then
        execute format('revoke execute on function %s from %I', fn, api_role);
      end if;
    end loop;
  end loop;
  grant execute on function app.issue_bill(uuid) to dealer_app;
  grant execute on function app.bill_by_token(text) to dealer_app;
  -- The payment text checks run as the member who records the payment.
  grant execute on function app.is_clean_text(text, boolean) to dealer_app;
end
$$;

-- The definer functions must run as a role that is not subject to row-level
-- security, or they would see only what the caller sees.
do $$
begin
  if exists (
    select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid in (
      'app.issue_bill(uuid)'::regprocedure,
      'app.bill_by_token(text)'::regprocedure,
      'app.check_payment()'::regprocedure,
      'app.apply_payment()'::regprocedure,
      'app.void_order_bill()'::regprocedure
    ) and not (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
  end if;
end
$$;

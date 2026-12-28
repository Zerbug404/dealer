-- 0034 Demo businesses (decision 0045; needs approval before it is applied to the live database)
--
-- A demo business is an ordinary row in `businesses` with `demo` set:
--   master  the prepared example. Nobody belongs to it, so nobody can change it.
--   copy    one invited person's own copy of a master. They own it, so every screen works, and
--           the same row-level security that separates real businesses separates copies.
-- Copies are made when someone opens a demo, shifted in time so the figures are recent, and
-- deleted after 14 days, or when the person starts again or loses access.
--
-- What a demo can never do is decided here, not in the interface: trade with a real business,
-- be seen by anyone but its person, keep a phone number that could be someone's, send an
-- email, invite a member, store a file, or change its address or state.
--
-- Additive: the running version of the app works with it. To undo, before any demo is loaded:
-- drop the new tables, columns and functions, and run 0014, 0020, 0023, 0026, 0030, 0031 and
-- 0032's versions of the changed functions again.

set local lock_timeout = '5s';

-- The rows -----------------------------------------------------------------------------------
alter table public.businesses
  add column demo text check (demo in ('master', 'copy')),
  add column demo_of uuid references public.businesses (id) on delete set null,
  add column demo_owner uuid references public.users (id) on delete set null,
  add column demo_until timestamptz,
  add constraint businesses_demo_copy check (
    case when demo = 'copy' then demo_until is not null
      else demo_until is null and demo_of is null and demo_owner is null end
  ),
  -- 010 is not a Sri Lankan operator, so no demo number can reach a person.
  add constraint businesses_demo_whatsapp check (
    demo is null or whatsapp = '' or whatsapp like '+9410%'
  ),
  add constraint businesses_demo_slug check ((demo is null) = (slug not like 'demo-%'));
-- One copy of each demo for each person.
create unique index businesses_demo_copy_idx on public.businesses (demo_owner, demo_of)
  where demo = 'copy';
create index businesses_demo_until_idx on public.businesses (demo_until) where demo = 'copy';

-- Demo pictures are files of the app itself (public/demo), so no copy stores any.
alter table public.businesses drop constraint businesses_logo_path_check,
  add constraint businesses_logo_path_check check (
    logo_path is null
    or logo_path ~ ('^' || id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$')
    or logo_path ~ '^demo/[a-z]+/[a-z0-9-]+\.(png|webp)$'
  );
alter table public.categories drop constraint categories_check,
  add constraint categories_check check (
    image_path is null
    or image_path ~ ('^' || business_id::text || '/categories/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$')
    or image_path ~ '^demo/[a-z]+/[a-z0-9-]+\.webp$'
  );
alter table public.products drop constraint products_check,
  add constraint products_check check (
    cardinality(images) <= 8 and array_position(images, null) is null
    and array_to_string(images, '|') ~ (
      '^((' || business_id::text || '/' || id::text
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|demo/[a-z]+/[a-z0-9-]+)\.webp(\||$))*$'
    )
  );

/* What a master shows people who may open it. */
create table public.demo_templates (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  kind text not null check (kind in ('store', 'buyer')),
  position integer not null check (position between 0 and 1000),
  industry text not null check (char_length(industry) between 1 and 60),
  summary text not null check (char_length(summary) between 1 and 300),
  /* The time of the newest thing in the master. Copies move everything by whole days. */
  anchor timestamptz not null,
  available boolean not null default true,
  /* Anyone may look at the master's store, without ordering. Off until a super admin says so. */
  is_public boolean not null default false,
  check (kind = 'store' or not is_public)
);

-- Who may open demos. Like seller_invitations, written before the person has an account, so
-- it has no business_id (docs/rules/tenancy.md, rule 1). RLS on, no grants.
create table public.demo_access (
  id uuid primary key default gen_random_uuid(),
  email text not null check (
    email = lower(btrim(email)) and char_length(email) <= 254
    and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  invited_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz,
  ended_by uuid references public.users (id) on delete set null,
  /* The last time an admin moved the end date or deleted the person's copies, and who. */
  changed_at timestamptz,
  changed_by uuid references public.users (id) on delete set null,
  opens integer not null default 0 check (opens >= 0),
  last_opened_at timestamptz
);
create unique index demo_access_live_idx on public.demo_access (email) where ended_at is null;

alter table public.demo_templates enable row level security;
alter table public.demo_templates force row level security;
alter table public.demo_access enable row level security;
alter table public.demo_access force row level security;

-- Who and what -------------------------------------------------------------------------------
create function app.is_demo(target uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
    select exists (select 1 from public.businesses b where b.id = target and b.demo is not null)
  $$;

-- True while a function below makes or deletes a demo. Never true for a real business,
-- whatever the setting says, so no rule about real orders, bills or payments can be skipped.
create function app.demo_copying(target uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
    select coalesce(current_setting('app.demo_copying', true), '') = 'on' and app.is_demo(target)
  $$;

create function app.demo_access_of(person uuid) returns uuid
  language sql stable security definer set search_path = '' as $$
    select a.id from public.demo_access a
    where a.ended_at is null and a.expires_at > now() and a.email in (
      select lower(btrim(g.identity_data ->> 'email')) from auth.identities g
      where g.user_id = person and g.provider = 'google'
        and g.identity_data ->> 'email_verified' = 'true'
    )
    order by a.expires_at desc limit 1
  $$;

-- A copy works for its person until it expires or their access ends, whichever is first.
create function app.demo_is_live(kind text, until timestamptz, person uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
    select kind = 'copy' and until > now() and app.demo_access_of(person) is not null
  $$;

create function app.is_public_demo(target uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
    select exists (
      select 1 from public.demo_templates t
      where t.business_id = target and t.kind = 'store' and t.available and t.is_public
    )
  $$;

-- Changes a function that a former migration made, in one place, or stops the migration when
-- it does not read as expected. Keeps the function's rights.
create function pg_temp.edit(fn regprocedure, old_text text, new_text text) returns void
  language plpgsql as $$
  declare
    body text := pg_get_functiondef(fn);
  begin
    if (length(body) - length(replace(body, old_text, ''))) <> length(old_text) then
      raise exception '% does not hold this text once: %', fn, old_text;
    end if;
    execute replace(body, old_text, new_text);
  end $$;

do $$ begin
  perform pg_temp.edit('app.is_member_of(uuid)', $a$b.status = 'active'$a$,
    $b$b.status = 'active'
        and (b.demo is null or app.demo_is_live(b.demo, b.demo_until, m.user_id))$b$);
  perform pg_temp.edit('app.current_business_id()', $a$b.status = 'active'$a$,
    $b$b.status = 'active'
      and (b.demo is null or app.demo_is_live(b.demo, b.demo_until, m.user_id))$b$);
  perform pg_temp.edit('app.person_may_preview_store(uuid, uuid, uuid)',
    $a$b.store_state <> 'none'$a$,
    $b$b.store_state <> 'none'
        and (b.demo is null or app.demo_is_live(b.demo, b.demo_until, person))$b$);

  -- A copy's store opens only for its person, named by a signed-in transaction or by
  -- withStore's viewer. A master's opens for everyone once a super admin makes it public.
  perform pg_temp.edit('app.store_id_for_slug(text)', $a$b.store_state = 'open'$a$,
    $b$case
        when b.demo is null then b.store_state = 'open'
        when b.demo = 'copy' then app.person_may_preview_store(b.id, coalesce(
          app.current_user_id(), nullif(current_setting('app.preview_user_id', true), '')::uuid
        ), null)
        else app.is_public_demo(b.id)
      end$b$);
  perform pg_temp.edit('app.current_store_id()', $a$(b.store_state = 'open' or$a$,
    $b$((b.demo is null and b.store_state = 'open') or app.is_public_demo(b.id) or$b$);

  -- The person is the seller and, in the same copy, its customer.
  perform pg_temp.edit('app.submit_order(text, uuid, uuid, jsonb, jsonb, bigint)',
    $a$(caller is not null and app.is_member_of(seller.id))$a$,
    $b$seller.demo = 'master'
    or (seller.demo is null and caller is not null and app.is_member_of(seller.id))$b$);

  -- Their own order opens as the buyer's page, not as the seller's.
  perform pg_temp.edit('app.order_viewer(uuid, text)',
    $a$when app.is_member_of(o.business_id) then 'seller'$a$,
    $b$when app.is_member_of(o.business_id) and not (app.is_demo(o.business_id) and coalesce(
        o.buyer_user_id = app.current_user_id() or app.is_member_of(o.buyer_business_id), false
      )) then 'seller'$b$);

  -- An order in a demo opens for the demo's person alone: no link, phone number or browser
  -- opens it for anyone else, a master's order opens for nobody, and all of it ends with the demo.
  perform pg_temp.edit('app.order_viewer(uuid, text)', $a$when o.customer_phone = '' then null$a$,
    $b$when app.is_demo(o.business_id) and not app.is_member_of(o.business_id) then null
      when o.customer_phone = '' then null$b$);
  perform pg_temp.edit('app.open_order(text, text)', $a$b.status = 'active' as shown$a$,
    $b$(b.status = 'active' and b.demo is null) as shown$b$);
  perform pg_temp.edit('app.open_order(text, text)', $a$(b.status = 'active' and not o.trade$a$,
    $b$(b.status = 'active' and b.demo is null and not o.trade$b$);
  perform pg_temp.edit('app.open_order(text, text)', $a$or o.customer_phone = '' then null$a$,
    $b$or o.customer_phone = '' or b.demo is not null then null$b$);
  perform pg_temp.edit('app.check_order_number(text, text, text)', $a$o.token = order_token$a$,
    $b$o.token = order_token and not app.is_demo(o.business_id)$b$);
  perform pg_temp.edit('app.my_own_purchases(integer, integer)', $a$o.source = 'guest'$a$,
    $b$o.source = 'guest'
      and (not app.is_demo(o.business_id) or app.is_member_of(o.business_id))$b$);

  -- Nothing about a demo is ever emailed.
  perform pg_temp.edit('app.new_order_email(text)', $a$b.status = 'active'$a$,
    $b$b.status = 'active' and b.demo is null$b$);
  perform pg_temp.edit('app.trade_request_email(text, uuid)', $a$seller.id = t.business_id$a$,
    $b$seller.id = t.business_id and seller.demo is null$b$);

  -- Nor stored, or counted as someone's real business.
  perform pg_temp.edit('dealer_storage.can_manage_logos(text)', $a$b.store_state <> 'none'$a$,
    $b$b.store_state <> 'none' and b.demo is null$b$);
  perform pg_temp.edit('dealer_storage.can_manage_product_images(text, text)',
    $a$b.store_state <> 'none'$a$, $b$b.store_state <> 'none' and b.demo is null$b$);
  perform pg_temp.edit('app.add_business(text, text, text, text, text, text)',
    $a$(select count(*) from public.memberships where user_id = v_user and role = 'owner')$a$,
    $b$(select count(*) from public.memberships m where m.user_id = v_user and m.role = 'owner'
      and not app.is_demo(m.business_id))$b$);
  perform pg_temp.edit('app.admin_business(uuid)', $a$b.id = target_business$a$,
    $b$b.id = target_business and b.demo is null$b$);

  perform pg_temp.edit('app.is_reserved_slug(text)', $a$p_slug like 'dealer%'$a$,
    $b$p_slug like 'dealer%' or p_slug = 'demo' or p_slug like 'demo-%'$b$);
end $$;

-- The admin lists and counts are about real businesses (as 0021, without demos).
create or replace function app.admin_business_matches(target public.businesses, search text)
  returns boolean
  language sql stable security definer set search_path = '' as $$
    select target.demo is null and (
      coalesce(btrim(search), '') = ''
      or position(lower(btrim(search)) in lower(target.name)) > 0
      or position(lower(btrim(search)) in target.slug) > 0
      or exists (
        select 1 from public.memberships m join public.users u on u.id = m.user_id
        where m.business_id = target.id and m.role = 'owner'
          and position(lower(btrim(search)) in lower(u.email)) > 0
      )
    )
  $$;

-- The switcher marks demos, and leaves out those that stopped working.
drop function app.my_businesses();
create function app.my_businesses()
  returns table (id uuid, slug text, name text, role text, status text, store_state text,
    demo boolean)
  language sql stable security definer set search_path = '' as $$
    select b.id, b.slug, b.name, m.role, b.status, b.store_state, b.demo is not null
    from public.memberships m
    join public.businesses b on b.id = m.business_id
    where m.user_id = app.current_user_id()
      and (b.demo is null or app.demo_is_live(b.demo, b.demo_until, m.user_id))
    order by b.demo is not null, lower(b.name), b.id
  $$;

-- Visits a person makes in their own copy count, so its analytics react. A preview of a real
-- store still counts nothing, and neither does a look at a master.
create or replace function app.refuse_preview_events() returns trigger
  language plpgsql set search_path = '' as $$
  declare
    kind text := app.demo_kind(new.business_id);
  begin
    if kind = 'master' and not app.demo_copying(new.business_id) then return null; end if;
    if kind is null and nullif(current_setting('app.preview_user_id', true), '') is not null then
      return null;
    end if;
    return new;
  end $$;
create function app.demo_kind(target uuid) returns text
  language sql stable security definer set search_path = '' as $$
    select b.demo from public.businesses b where b.id = target
  $$;

-- What nobody can do to a demo ---------------------------------------------------------------
create function app.guard_demo_business() returns trigger
  language plpgsql set search_path = '' as $$
  begin
    if new.demo is distinct from old.demo then
      raise exception 'a business never becomes or stops being a demo' using errcode = 'DL005';
    end if;
    if old.demo is not null and not app.demo_copying(old.id)
      and (new.slug, new.status, new.store_state, new.whatsapp)
        is distinct from (old.slug, old.status, old.store_state, old.whatsapp) then
      raise exception 'this stays as it is in a demo' using errcode = 'DL005';
    end if;
    return new;
  end $$;
create trigger businesses_demo_guard before update on public.businesses
  for each row execute function app.guard_demo_business();

-- Members come only from app.open_demo, and never to a master. Nobody is invited.
create function app.guard_demo_people() returns trigger
  language plpgsql set search_path = '' as $$
  declare
    kind text := app.demo_kind(new.business_id);
  begin
    if kind = 'master' or (kind = 'copy' and (
      tg_table_name = 'invitations' or not app.demo_copying(new.business_id)
    )) then
      raise exception 'a demo has no team' using errcode = 'DL005';
    end if;
    return new;
  end $$;
create trigger memberships_demo_guard before insert or update of business_id on public.memberships
  for each row execute function app.guard_demo_people();
create trigger invitations_demo_guard before insert on public.invitations
  for each row execute function app.guard_demo_people();

-- Demos trade only with demos, a master not at all, and only with made-up numbers.
create function app.guard_demo_trade() returns trigger
  language plpgsql set search_path = '' as $$
  declare
    seller text := app.demo_kind(new.business_id);
  begin
    if app.demo_copying(new.business_id) then return new; end if;
    if seller = 'master'
      or (new.buyer_business_id is not null
        and (seller is null) <> (app.demo_kind(new.buyer_business_id) is null)) then
      raise exception 'demo and real businesses do not trade' using errcode = 'DL005';
    end if;
    return new;
  end $$;
create trigger orders_demo_guard before insert on public.orders
  for each row execute function app.guard_demo_trade();
create trigger trade_access_demo_guard
  before insert or update of business_id, buyer_business_id on public.trade_access
  for each row execute function app.guard_demo_trade();
create function app.guard_demo_phone() returns trigger
  language plpgsql set search_path = '' as $$
  begin
    if new.customer_phone <> '' and new.customer_phone not like '9410%'
      and app.is_demo(new.business_id) then
      raise exception 'a demo keeps no real phone number' using errcode = 'DL005';
    end if;
    return new;
  end $$;
create trigger orders_demo_phone before insert or update of customer_phone on public.orders
  for each row execute function app.guard_demo_phone();

-- Copying brings finished bills and payments as they are, and starting again deletes them. The
-- rules that keep real ones stay: app.demo_copying is false for every real business.
drop trigger payments_check on public.payments;
create trigger payments_check before insert or update on public.payments
  for each row when (not app.demo_copying(new.business_id)) execute function app.check_payment();
drop trigger payments_apply_insert on public.payments;
create trigger payments_apply_insert after insert on public.payments
  for each row when (not app.demo_copying(new.business_id)) execute function app.apply_payment();
drop trigger bills_keep on public.bills;
create trigger bills_keep before update or delete on public.bills
  for each row when (not app.demo_copying(old.business_id)) execute function app.keep_bill();
drop trigger bill_items_keep on public.bill_items;
create trigger bill_items_keep before update or delete on public.bill_items
  for each row when (not app.demo_copying(old.business_id)) execute function app.keep_bill();
drop trigger order_items_check_change on public.order_items;
create trigger order_items_check_change before update or delete on public.order_items
  for each row when (not app.demo_copying(old.business_id))
  execute function app.check_order_item_change();

-- Making and deleting copies -----------------------------------------------------------------
-- A master's id for one copy: the same each time, so that rows still point at each other.
create function app.demo_id(copy uuid, original uuid) returns uuid
  language sql immutable strict set search_path = '' as $$
    select overlay(overlay(md5(copy::text || original::text) placing '4' from 13) placing '8' from 17)::uuid
  $$;

-- Copies one table's rows of a master. Ids get the copy's own, times move by whole days, every
-- order gets a new secret link, and the example buyer becomes the person's own. Members of
-- staff are never copied: a master has none. Works from the catalogue, so that a column added
-- later comes along.
create function app.copy_demo_rows(
  source text, master uuid, copy uuid, shift interval, person uuid, buyer_master uuid, buyer uuid
) returns void
  language plpgsql security definer set search_path = '' as $$
  declare
    names text;
    vals text;
  begin
    select string_agg(format('%I', a.attname), ', ' order by a.attnum),
      string_agg(case
        when a.attname = 'business_id' then '$2'
        when a.attname = 'buyer_business_id' then 'case when r.buyer_business_id = $5 then $6 else r.buyer_business_id end'
        when a.attname = 'buyer_user_id' then 'case when r.buyer_business_id = $5 then $4 end'
        when a.attname = 'submission_id' then 'null'
        when a.attname = 'token' then $t$translate(rtrim(encode(decode(
          replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
          'hex'), 'base64'), '='), '+/', '-_')$t$
        when exists (
          select 1 from pg_catalog.pg_constraint c
          where c.conrelid = a.attrelid and c.contype = 'f'
            and c.confrelid = 'public.users'::regclass and c.conkey = array[a.attnum]
        ) then 'null'
        when a.atttypid = 'uuid'::regtype then format('app.demo_id($2, r.%I)', a.attname)
        when a.atttypid = 'timestamptz'::regtype then format('r.%I + $3', a.attname)
        when a.atttypid = 'date'::regtype then format('(r.%I + $3)::date', a.attname)
        else format('r.%I', a.attname)
      end, ', ' order by a.attnum)
    into names, vals
    from pg_catalog.pg_attribute a
    where a.attrelid = ('public.' || source)::regclass
      and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';
    execute format('insert into public.%I (%s) select %s from public.%I r where r.business_id = $1',
      source, names, vals, source)
      using master, copy, shift, person, buyer_master, buyer;
  end $$;

create function app.copy_demo_business(
  master uuid, person uuid, shift interval, new_state text
) returns uuid
  language plpgsql security definer set search_path = '' as $$
  declare
    original public.businesses%rowtype;
    copy uuid := gen_random_uuid();
    new_slug text := 'demo-' || left(replace(gen_random_uuid()::text, '-', ''), 16);
  begin
    select * into strict original from public.businesses b where b.id = master and b.demo = 'master';
    original.id := copy;
    -- Links inside the settings, such as a banner's, lead to the copy.
    original.settings := replace(
      original.settings::text, '"/' || original.slug, '"/' || new_slug)::jsonb;
    original.slug := new_slug;
    original.store_state := new_state;
    original.created_at := original.created_at + shift;
    original.demo := 'copy';
    original.demo_of := master;
    original.demo_owner := person;
    original.demo_until := now() + interval '14 days';
    insert into public.businesses select original.*;
    insert into public.memberships (business_id, user_id, role) values (copy, person, 'owner');
    return copy;
  end $$;

create function app.delete_demo(target uuid) returns void
  language plpgsql security definer set search_path = '' as $$
  begin
    if not app.is_demo(target) then
      raise exception 'not a demo' using errcode = 'DL005';
    end if;
    perform set_config('app.demo_copying', 'on', true);
    delete from public.payments where business_id = target;
    delete from public.bill_items where business_id = target;
    delete from public.bills where business_id = target;
    delete from public.orders where business_id = target;
    delete from public.analytics_events where business_id = target;
    delete from public.trade_access where business_id = target or buyer_business_id = target;
    delete from public.businesses where id = target;
    perform set_config('app.demo_copying', '', true);
  end $$;

-- Removes a few copies that nobody can open any more. Called when someone opens a demo.
create function app.sweep_demos() returns void
  language plpgsql security definer set search_path = '' as $$
  declare
    old_copy uuid;
  begin
    for old_copy in
      select b.id from public.businesses b
      where b.demo = 'copy'
        and (b.demo_until < now() or app.demo_access_of(b.demo_owner) is null)
        -- The example buyer goes after the stores that hold its orders.
        and (b.store_state <> 'none' or not exists (
          select 1 from public.orders o where o.buyer_business_id = b.id
        ))
      order by b.demo_until limit 10 for update skip locked
    loop
      perform app.delete_demo(old_copy);
    end loop;
  end $$;

-- The person's own copy of a demo store: the one they have, or a new one. Also gives them the
-- example buyer, so they can order as a trade customer. Returns its address.
create function app.open_demo(master uuid) returns text
  language plpgsql security definer set search_path = '' as $$
  declare
    person uuid := app.current_user_id();
    access uuid;
    template public.demo_templates%rowtype;
    buyer_template public.demo_templates%rowtype;
    buyer uuid;
    copy uuid;
    shift interval;
    address text;
    source text;
  begin
    -- One at a time for each person, so two presses never make two copies.
    perform 1 from public.users u where u.id = person for update;
    access := app.demo_access_of(person);
    if access is null then raise exception 'no demo access' using errcode = '42501'; end if;

    select b.slug into address from public.businesses b
    where b.demo_owner = person and b.demo_of = master and b.demo_until > now();
    if found then return address; end if;

    select * into template from public.demo_templates t
    where t.business_id = master and t.kind = 'store' and t.available;
    if not found then return null; end if;
    if not app.hit_rate_limit('demo-open:user:' || person::text, 20, 3600) then
      raise exception 'too many demos' using errcode = 'DL006';
    end if;
    for copy in select b.id from public.businesses b
      where b.demo_owner = person and b.demo_until <= now()
      order by b.store_state = 'none'
    loop
      perform app.delete_demo(copy);
    end loop;
    perform app.sweep_demos();
    -- About 2 MB each: keeps demos well inside the database plan.
    if (select count(*) from public.businesses b where b.demo = 'copy') >= 100 then
      raise exception 'too many demos' using errcode = 'DL006';
    end if;

    perform set_config('app.demo_copying', 'on', true);
    select * into buyer_template from public.demo_templates t where t.kind = 'buyer'
      order by t.position limit 1;
    if found then
      select b.id into buyer from public.businesses b
        where b.demo_owner = person and b.demo_of = buyer_template.business_id;
      if not found then
        buyer := app.copy_demo_business(buyer_template.business_id, person,
          date_trunc('day', now() - buyer_template.anchor), 'none');
      else
        -- Lives as long as the newest store it buys from.
        update public.businesses b set demo_until = now() + interval '14 days' where b.id = buyer;
      end if;
    end if;

    -- Whole days, so that every order keeps its time of day and nothing is in the future.
    shift := make_interval(days => floor(extract(epoch from now() - template.anchor) / 86400)::integer);
    copy := app.copy_demo_business(master, person, shift, 'open');
    foreach source in array array[
      'price_lists', 'categories', 'products', 'product_variants', 'prices', 'trade_access',
      'orders', 'order_items', 'order_activity', 'bills', 'bill_items', 'payments',
      'analytics_events'
    ] loop
      perform app.copy_demo_rows(source, master, copy, shift, person,
        buyer_template.business_id, buyer);
    end loop;
    perform set_config('app.demo_copying', '', true);
    update public.demo_access a set opens = a.opens + 1, last_opened_at = now() where a.id = access;
    return (select b.slug from public.businesses b where b.id = copy);
  end $$;

-- Deletes the person's own copy and makes a new one.
create function app.restart_demo(copy_slug text) returns text
  language plpgsql security definer set search_path = '' as $$
  declare
    target public.businesses%rowtype;
  begin
    perform 1 from public.users u where u.id = app.current_user_id() for update;
    select * into target from public.businesses b
    where b.slug = copy_slug and b.demo = 'copy' and b.demo_owner = app.current_user_id()
      and exists (select 1 from public.demo_templates t
        where t.business_id = b.demo_of and t.kind = 'store' and t.available);
    if not found or app.demo_access_of(target.demo_owner) is null then return null; end if;
    if not app.hit_rate_limit('demo-restart:user:' || target.demo_owner::text, 10, 3600) then
      raise exception 'too many demos' using errcode = 'DL006';
    end if;
    perform app.delete_demo(target.id);
    return app.open_demo(target.demo_of);
  end $$;

-- When the person's access ends, or null without any.
create function app.my_demo_access() returns timestamptz
  language sql stable security definer set search_path = '' as $$
    select a.expires_at from public.demo_access a
    where a.id = app.demo_access_of(app.current_user_id())
  $$;

create function app.demo_businesses()
  returns table (id uuid, name text, business_type text, city text, industry text, summary text,
    logo_path text, trade boolean, copy_slug text, copy_until timestamptz)
  language sql stable security definer set search_path = '' as $$
    select b.id, b.name, b.business_type, b.city, t.industry, t.summary, b.logo_path,
      exists (select 1 from public.price_lists l where l.business_id = b.id and not l.is_retail),
      c.slug, c.demo_until
    from public.demo_templates t
    join public.businesses b on b.id = t.business_id
    left join public.businesses c on c.demo_of = b.id and c.demo_owner = app.current_user_id()
      and c.demo_until > now()
    where t.kind = 'store' and (t.available or c.id is not null)
      and app.demo_access_of(app.current_user_id()) is not null
    order by t.position, b.name
  $$;

alter table public.audit_log drop constraint audit_log_action_check;
alter table public.audit_log add constraint audit_log_action_check check (action in (
  'business_suspended', 'business_restored', 'store_opened', 'store_declined', 'store_closed',
  'demo_changed'));

-- Super Admin --------------------------------------------------------------------------------
create function app.admin_demo_access(page_size integer, page_offset integer)
  returns table (id uuid, email text, created_at timestamptz, expires_at timestamptz,
    ended_at timestamptz, opens integer, last_opened_at timestamptz, copies bigint, total bigint)
  language plpgsql stable security definer set search_path = '' as $$
  begin
    perform app.require_platform_admin();
    return query
      select a.id, a.email, a.created_at, a.expires_at, a.ended_at, a.opens, a.last_opened_at,
        case when a.ended_at is null then (
          select count(*) from public.businesses b
          where b.demo = 'copy' and b.store_state = 'open' and exists (
            select 1 from auth.identities g
            where g.user_id = b.demo_owner and g.provider = 'google'
              and lower(btrim(g.identity_data ->> 'email')) = a.email
          )
        ) else 0 end,
        count(*) over ()
      from public.demo_access a
      order by (a.ended_at is null and a.expires_at > now()) desc, a.created_at desc, a.id
      limit least(greatest(coalesce(page_size, 25), 1), 100)
      offset greatest(coalesce(page_offset, 0), 0);
  end $$;

-- Gives access for some days, or moves the end date of access that is still on.
create function app.admin_give_demo_access(person_email text, days integer) returns text
  language plpgsql security definer set search_path = '' as $$
  declare
    address constant text := lower(btrim(person_email));
  begin
    perform app.require_super_admin();
    if days is null or days not between 1 and 365 then return 'invalid'; end if;
    perform app.sweep_demos();
    update public.demo_access a set expires_at = now() + make_interval(days => days),
      changed_at = now(), changed_by = app.current_user_id()
      where a.email = address and a.ended_at is null;
    if found then return 'changed'; end if;
    insert into public.demo_access (email, invited_by, expires_at)
      values (address, app.current_user_id(), now() + make_interval(days => days));
    return 'given';
  exception when check_violation or not_null_violation then
    return 'invalid';
  end $$;

-- Deletes the copies of the person with this access; `ending` also ends the access.
create function app.admin_clear_demos(target_access uuid, ending boolean) returns boolean
  language plpgsql security definer set search_path = '' as $$
  declare
    person_email text;
    copy uuid;
  begin
    perform app.require_super_admin();
    select a.email into person_email from public.demo_access a
      where a.id = target_access and a.ended_at is null for update;
    if not found then return false; end if;
    if ending then
      update public.demo_access a set ended_at = now(), ended_by = app.current_user_id()
        where a.id = target_access;
    end if;
    update public.demo_access a set changed_at = now(), changed_by = app.current_user_id()
      where a.id = target_access;
    for copy in select b.id from public.businesses b
      where b.demo = 'copy' and exists (
        select 1 from auth.identities g
        where g.user_id = b.demo_owner and g.provider = 'google'
          and lower(btrim(g.identity_data ->> 'email')) = person_email
      )
      order by b.store_state = 'none'
    loop
      perform app.delete_demo(copy);
    end loop;
    return true;
  end $$;

create function app.admin_demo_templates()
  returns table (id uuid, slug text, name text, industry text, available boolean,
    is_public boolean, copies bigint)
  language plpgsql stable security definer set search_path = '' as $$
  begin
    perform app.require_platform_admin();
    return query
      select b.id, b.slug, b.name, t.industry, t.available, t.is_public,
        (select count(*) from public.businesses c where c.demo_of = b.id and c.demo_until > now())
      from public.demo_templates t join public.businesses b on b.id = t.business_id
      where t.kind = 'store' order by t.position, b.name;
  end $$;

create function app.admin_set_demo(target uuid, now_available boolean, now_public boolean)
  returns boolean
  language plpgsql security definer set search_path = '' as $$
  begin
    perform app.require_super_admin();
    if now_available is null or now_public is null then return false; end if;
    update public.demo_templates t set available = now_available, is_public = now_public
      where t.business_id = target and t.kind = 'store';
    if not found then return false; end if;
    insert into public.audit_log (business_id, actor_user_id, action, reason)
      values (target, app.current_user_id(), 'demo_changed',
        case when now_available then 'On offer' else 'Not on offer' end
        || case when now_public then ', store public' else ', store not public' end);
    return true;
  end $$;

-- Rights: the app role may call what the screens use, nothing else. --------------------------
do $$
declare
  fn text;
  other_role text;
  internal constant text[] := array[
    'app.is_demo(uuid)', 'app.demo_access_of(uuid)',
    'app.demo_is_live(text, timestamptz, uuid)', 'app.is_public_demo(uuid)',
    'app.demo_id(uuid, uuid)',
    'app.copy_demo_rows(text, uuid, uuid, interval, uuid, uuid, uuid)',
    'app.copy_demo_business(uuid, uuid, interval, text)', 'app.delete_demo(uuid)',
    'app.sweep_demos()'
  ];
  -- The app role changes rows itself, so its triggers must be able to ask these.
  callable constant text[] := array[
    'app.demo_kind(uuid)', 'app.demo_copying(uuid)', 'app.my_businesses()',
    'app.my_demo_access()', 'app.demo_businesses()', 'app.open_demo(uuid)',
    'app.restart_demo(text)', 'app.admin_demo_access(integer, integer)',
    'app.admin_give_demo_access(text, integer)', 'app.admin_clear_demos(uuid, boolean)',
    'app.admin_demo_templates()', 'app.admin_set_demo(uuid, boolean, boolean)'
  ];
begin
  revoke all on public.demo_templates, public.demo_access from public;
  foreach fn in array internal || callable loop
    execute format('revoke execute on function %s from public', fn);
  end loop;
  foreach other_role in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = other_role) then
      execute format('revoke all on public.demo_templates, public.demo_access from %I', other_role);
      foreach fn in array internal || callable loop
        execute format('revoke execute on function %s from %I', fn, other_role);
      end loop;
    end if;
  end loop;
  foreach fn in array callable loop
    execute format('grant execute on function %s to dealer_app', fn);
  end loop;
  if exists (
    select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid = any ((internal || callable)::regprocedure[]) and not (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
  end if;
end
$$;

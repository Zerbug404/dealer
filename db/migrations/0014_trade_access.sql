-- M3 ticket 7, part 1: trade access (docs/specs/M3-pricing.md).
-- One record per seller and buyer business. The seller's owners read and decide
-- their records; buyers reach only their own record, through definer functions.
-- The functions that return trade prices to buyers come with ticket 10.

create table trade_access (
  id uuid primary key default gen_random_uuid(),
  -- The seller.
  business_id uuid not null references businesses (id) on delete cascade,
  buyer_business_id uuid not null references businesses (id) on delete cascade,
  price_list_id uuid,
  status text not null default 'requested'
    check (status in ('requested', 'approved', 'declined', 'revoked')),
  message text check (char_length(message) between 1 and 500),
  requested_by uuid references users (id) on delete set null,
  requested_at timestamptz not null default now(),
  decided_by uuid references users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, buyer_business_id),
  check (business_id <> buyer_business_id),
  -- A record holds a price list exactly while it is approved.
  check ((status = 'approved') = (price_list_id is not null)),
  -- Every status but requested is a decision with a time.
  check ((status = 'requested') = (decided_at is null)),
  -- The list is always one of the seller's own lists. Restrict: a list stays while
  -- an approved buyer uses it (the Price lists page asks to move them first).
  foreign key (business_id, price_list_id) references price_lists (business_id, id)
    on delete restrict
);

create index trade_access_buyer_idx on trade_access (buyer_business_id);

create trigger trade_access_updated_at before update on trade_access
  for each row execute function app.touch_updated_at();

alter table trade_access enable row level security;
alter table trade_access force row level security;

-- Only the seller's owners read and decide (docs/glossary.md: trade access is
-- owner-only). Buyers never touch the table directly.
create policy trade_access_owner_select on trade_access
  for select to dealer_app
  using (business_id = (select app.current_business_id()) and (select app.is_current_owner()));

-- Owners never put a record back to requested; only a buyer's new request does.
create policy trade_access_owner_update on trade_access
  for update to dealer_app
  using (business_id = (select app.current_business_id()) and (select app.is_current_owner()))
  with check (business_id = (select app.current_business_id()) and status <> 'requested');

-- Not requested_by or decided_by: user ids of the buyer's or seller's people are
-- nothing the seller's pages need.
grant select (id, business_id, buyer_business_id, price_list_id, status, message, requested_at,
  decided_at, created_at, updated_at) on trade_access to dealer_app;
grant update (status, price_list_id) on trade_access to dealer_app;

do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on trade_access from %I', api_role);
    end if;
  end loop;
end
$$;

-- Status changes ---------------------------------------------------------------
-- requested -> approved | declined; approved -> revoked; an approved record may
-- change its list; declined | revoked -> requested (a new request). Approving uses a
-- list other than Retail. Every change of status records who and when.
create or replace function app.check_trade_access_change() returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if not (
    (old.status = 'requested' and new.status in ('approved', 'declined'))
    or (old.status = 'approved' and new.status in ('approved', 'revoked'))
    or (old.status in ('declined', 'revoked') and new.status = 'requested')
  ) then
    raise exception 'trade access cannot go from % to %', old.status, new.status
      using errcode = 'check_violation';
  end if;

  if new.status = 'approved' and exists (
    select 1 from public.price_lists l where l.id = new.price_list_id and l.is_retail
  ) then
    raise exception 'approve with a list other than Retail' using errcode = 'check_violation';
  end if;

  -- A new list for an approved buyer keeps who approved them and when.
  if new.status <> 'requested' and new.status is distinct from old.status then
    new.decided_by := app.current_user_id();
    new.decided_at := now();
  end if;
  return new;
end
$$;

create trigger trade_access_change before update on trade_access
  for each row
  when (old.status is distinct from new.status or old.price_list_id is distinct from new.price_list_id)
  execute function app.check_trade_access_change();

-- Buyer functions -----------------------------------------------------------------
-- Called in a withUser transaction (app.user_id only). Each one checks that the
-- caller is a member of the buyer business, so a "buying as" id is never trusted.

-- True when the current user is a member of the business and it is active.
create or replace function app.is_member_of(target_business_id uuid) returns boolean
  language sql stable security definer
  set search_path = ''
  as $$
    select exists (
      select 1 from public.memberships m
      join public.businesses b on b.id = m.business_id
      where m.business_id = target_business_id
        and m.user_id = app.current_user_id()
        and b.status = 'active'
    )
  $$;

-- Sends or reopens a request. Returns the record's status after the call:
--   'requested' or 'approved' (an open or approved record is left as it is),
--   'declined' or 'revoked' when the last decision is under 7 days old ("wait"),
--   'limited' when a rate limit refused it,
--   null when the caller may not ask: not a member, no such active store, or their
--   own store. The two rate limits (10 an hour per person, 3 a day per seller and
--   buyer) live here so no caller can skip them.
create or replace function app.request_trade_access(
  store_slug text, buyer_id uuid, request_message text
) returns text
  language plpgsql volatile security definer
  set search_path = ''
as $$
declare
  seller_id uuid;
  caller uuid := app.current_user_id();
  note text := nullif(btrim(request_message, E' \t\r\n'), '');
  existing public.trade_access%rowtype;
begin
  if caller is null or buyer_id is null or app.setting_business_id() is not null then
    return null;
  end if;
  if note is not null and char_length(note) > 500 then
    raise exception 'message too long' using errcode = '22023';
  end if;

  seller_id := app.store_id_for_slug(store_slug);
  if seller_id is null or seller_id = buyer_id or not app.is_member_of(buyer_id) then
    return null;
  end if;

  select * into existing from public.trade_access t
  where t.business_id = seller_id and t.buyer_business_id = buyer_id
  for update;

  if found and existing.status in ('requested', 'approved') then
    return existing.status;
  end if;
  if found and existing.decided_at > now() - interval '7 days' then
    return existing.status;
  end if;

  if not app.hit_rate_limit('trade-request:user:' || caller::text, 10, 3600)
    or not app.hit_rate_limit(
      'trade-request:seller:' || seller_id::text || ':buyer:' || buyer_id::text, 3, 86400
    ) then
    return 'limited';
  end if;

  if found then
    update public.trade_access
    set status = 'requested', price_list_id = null, message = note, requested_by = caller,
      requested_at = now(), decided_by = null, decided_at = null
    where id = existing.id;
  else
    -- A request sent at the same moment by another member wins; this one is the same.
    insert into public.trade_access (business_id, buyer_business_id, message, requested_by)
    values (seller_id, buyer_id, note, caller)
    on conflict (business_id, buyer_business_id) do nothing;
  end if;
  return 'requested';
end
$$;

-- The buyer's own record at one store: its status and dates, plus the list label
-- and strike setting only while approved. Nothing when there is no record or the
-- caller is not a member of the buyer business.
create or replace function app.my_trade_access(store_slug text, buyer_id uuid)
  returns table (
    status text, list_label text, show_retail_strike boolean,
    requested_at timestamptz, decided_at timestamptz
  )
  language sql stable security definer
  set search_path = ''
  as $$
    select t.status,
      case when t.status = 'approved' then l.label end,
      case when t.status = 'approved' then l.show_retail_strike end,
      t.requested_at, t.decided_at
    from public.trade_access t
    left join public.price_lists l on l.id = t.price_list_id
    where t.business_id = app.store_id_for_slug(store_slug)
      and t.buyer_business_id = buyer_id
      and app.setting_business_id() is null
      and app.is_member_of(buyer_id)
  $$;

-- Seller function ------------------------------------------------------------------

-- Public fields of the buyer businesses that have a record with the current
-- business, for its owners only.
create or replace function app.trade_buyers()
  returns table (id uuid, name text, business_type text, city text)
  language sql stable security definer
  set search_path = ''
  as $$
    select b.id, b.name, b.business_type, b.city
    from public.trade_access t
    join public.businesses b on b.id = t.buyer_business_id
    where t.business_id = app.current_business_id()
      and app.is_current_owner()
  $$;

-- Execute rights: the app role only, except app.is_member_of, which only the
-- functions above call. The API roles never reach the app schema.
do $$
declare
  fn text;
  api_role text;
begin
  foreach fn in array array[
    'app.is_member_of(uuid)', 'app.request_trade_access(text, uuid, text)',
    'app.my_trade_access(text, uuid)', 'app.trade_buyers()'
  ] loop
    execute format('revoke execute on function %s from public', fn);
    foreach api_role in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = api_role) then
        execute format('revoke execute on function %s from %I', fn, api_role);
      end if;
    end loop;
    if fn <> 'app.is_member_of(uuid)' then
      execute format('grant execute on function %s to dealer_app', fn);
    end if;
  end loop;
end
$$;

-- The definer functions read trade_access, which forces row-level security, so
-- they must run as a role that is not subject to it (as in 0001 and 0009).
do $$
begin
  if exists (
    select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid in (
      'app.is_member_of(uuid)'::regprocedure,
      'app.request_trade_access(text, uuid, text)'::regprocedure,
      'app.my_trade_access(text, uuid)'::regprocedure, 'app.trade_buyers()'::regprocedure
    ) and not (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
  end if;
end
$$;

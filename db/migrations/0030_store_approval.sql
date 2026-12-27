-- 0030 Store approval, seller invitations and buying-only businesses (decision 0032; needs
-- approval before it is applied to the live database)
--
-- Every business has a store state, separate from `status` (suspension):
--   none      it only buys: no store address of its own, no catalogue, no files
--   closed    it sells, but its store is not open yet (or DEALER closed it)
--   waiting   its owner asked DEALER to open the store
--   open      buyers can use the store
--   declined  DEALER said no, with a message; the owner may ask again
-- Only a person DEALER invited can set up a store, and only a super admin can open one.
-- Anyone signed in can add a business that only buys. Stores that exist now stay open.
-- The app that was live before this keeps working with it.

set local lock_timeout = '5s';

-- Existing rows get 'open' from the first default; everything made later starts closed.
alter table businesses
  add column store_state text not null default 'open'
    check (store_state in ('none', 'closed', 'waiting', 'open', 'declined')),
  add column store_requested_at timestamptz,
  add column store_decided_at timestamptz,
  add column store_message text check (char_length(btrim(store_message)) between 1 and 500);
alter table businesses alter column store_state set default 'closed';
create index businesses_waiting_idx on businesses (store_requested_at)
  where store_state = 'waiting';

-- Seller invitations --------------------------------------------------------------
-- The Google email of a person who may set up one store. No business_id: it is written
-- before the business exists (docs/rules/tenancy.md, rule 1). RLS on, no grants: only the
-- functions below reach it.
create table seller_invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null check (
    email = lower(btrim(email)) and char_length(email) <= 254
    and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  invited_by uuid not null references users (id),
  created_at timestamptz not null default now(),
  withdrawn_by uuid references users (id),
  withdrawn_at timestamptz,
  used_at timestamptz,
  used_by uuid references users (id) on delete set null,
  used_for uuid references businesses (id) on delete set null,
  check (used_at is null or withdrawn_at is null)
);
create unique index seller_invitations_open_idx on seller_invitations (email)
  where used_at is null and withdrawn_at is null;
create index seller_invitations_time_idx on seller_invitations (created_at desc);
alter table seller_invitations enable row level security;
alter table seller_invitations force row level security;

-- The emails of the Google accounts of the person in app.user_id. From the Google identity,
-- which only Google fills in: a person can ask Supabase to change the email on their
-- account. Internal.
create or replace function app.my_google_emails() returns setof text
  language sql stable security definer
  set search_path = ''
  as $$
    select lower(btrim(g.identity_data ->> 'email')) from auth.identities g
    where g.user_id = app.current_user_id() and g.provider = 'google'
      and g.identity_data ->> 'email_verified' = 'true'
  $$;

-- Whether the person in app.user_id may set up a store now. The rule to change, here and in
-- app.use_seller_invitation, when anyone may register as a seller.
create or replace function app.may_set_up_store() returns boolean
  language sql stable security definer
  set search_path = ''
  as $$
    select exists (
      select 1 from public.seller_invitations i
      where i.used_at is null and i.withdrawn_at is null
        and i.email in (select app.my_google_emails())
    )
  $$;

-- Spends the person's invitation on a business, or stops everything (DL004). Internal.
create or replace function app.use_seller_invitation(target_business uuid) returns void
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  declare
    invitation uuid;
  begin
    -- The lock makes a second request at the same moment wait, then find it used.
    select i.id into invitation from public.seller_invitations i
      where i.used_at is null and i.withdrawn_at is null
        and i.email in (select app.my_google_emails())
      order by i.created_at, i.id limit 1
      for update;
    if invitation is null then
      raise exception 'not_invited' using errcode = 'DL004';
    end if;
    update public.seller_invitations
      set used_at = now(), used_by = app.current_user_id(), used_for = target_business
      where id = invitation;
  end
  $$;

-- Creating a business -------------------------------------------------------------
-- The internal address of a business that only buys. No store can take one like it.
create or replace function app.is_reserved_slug(p_slug text) returns boolean
  language sql stable
  set search_path = ''
  as $$
    select p_slug like 'dealer%' or p_slug ~ '^buyer-[0-9a-f]{16}$'
      or exists (select 1 from app.reserved_slugs r where r.slug = p_slug)
  $$;

-- The shared part: locks the person, checks their limit and number, and makes the business,
-- its owner and its Retail list. Internal.
create or replace function app.add_business(
  p_slug text, p_name text, p_business_type text, p_city text, p_whatsapp text, p_state text
) returns uuid
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  declare
    v_user uuid := app.current_user_id();
    v_business uuid;
  begin
    -- Lock the user row so that two requests at once cannot pass the limit.
    perform 1 from public.users where id = v_user for update;
    if v_user is null or not found then
      raise exception 'no_user' using errcode = '42501';
    end if;
    if (select count(*) from public.memberships where user_id = v_user and role = 'owner') >= 10 then
      raise exception 'business_limit' using errcode = 'DL001';
    end if;
    if p_whatsapp is null or p_whatsapp !~ '^\+[1-9][0-9]{7,14}$' then
      raise exception 'invalid_whatsapp' using errcode = 'DL003';
    end if;
    insert into public.businesses (slug, name, business_type, city, whatsapp, store_state)
    values (p_slug, trim(p_name), p_business_type, trim(p_city), p_whatsapp, p_state)
    returning id into v_business;
    insert into public.memberships (business_id, user_id, role)
    values (v_business, v_user, 'owner');
    insert into public.price_lists (business_id, name, label, is_retail)
    values (v_business, 'Retail', 'Retail', true);
    return v_business;
  end
  $$;

-- A business that sells, for an invited person. Its store starts closed. Error codes as in
-- 0003, and DL004 not invited.
create or replace function app.create_business(
  p_slug text, p_name text, p_business_type text, p_city text, p_whatsapp text
) returns uuid
  language plpgsql security definer
  set search_path = ''
  as $$
  declare
    v_business uuid;
  begin
    if app.current_user_id() is null then
      raise exception 'no_user' using errcode = '42501';
    end if;
    if not app.may_set_up_store() then
      raise exception 'not_invited' using errcode = 'DL004';
    end if;
    if app.is_reserved_slug(p_slug) then
      raise exception 'slug_reserved' using errcode = 'DL002';
    end if;
    v_business := app.add_business(p_slug, p_name, p_business_type, p_city, p_whatsapp, 'closed');
    perform app.use_seller_invitation(v_business);
    return v_business;
  end
  $$;

-- A business that only buys, for anyone signed in. Returns its internal address.
create or replace function app.create_buying_business(p_name text, p_city text, p_whatsapp text)
  returns table (id uuid, slug text)
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  declare
    v_slug text := 'buyer-' || left(replace(gen_random_uuid()::text, '-', ''), 16);
  begin
    return query select app.add_business(v_slug, p_name, 'other', p_city, p_whatsapp, 'none'), v_slug;
  end
  $$;

-- Turns the current business from buying only into one that sells, with a store address,
-- for an invited owner. Its store starts closed. Purchases and team stay.
create or replace function app.start_selling(p_slug text, p_business_type text) returns void
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  declare
    v_business uuid := app.current_business_id();
  begin
    if v_business is null or not app.is_current_owner() then
      raise exception 'not an owner' using errcode = '42501';
    end if;
    perform 1 from public.businesses b
      where b.id = v_business and b.store_state = 'none' for update;
    if not found then
      raise exception 'already sells' using errcode = '22023';
    end if;
    if not app.may_set_up_store() then
      raise exception 'not_invited' using errcode = 'DL004';
    end if;
    if app.is_reserved_slug(p_slug) then
      raise exception 'slug_reserved' using errcode = 'DL002';
    end if;
    update public.businesses b
      set slug = p_slug, business_type = p_business_type, store_state = 'closed'
      where b.id = v_business;
    perform app.use_seller_invitation(v_business);
  end
  $$;

-- What a business that only buys may not do -----------------------------------------
create or replace function app.current_business_sells() returns boolean
  language sql stable security definer
  set search_path = ''
  as $$
    select exists (
      select 1 from public.businesses b
      where b.id = app.current_business_id() and b.store_state <> 'none'
    )
  $$;

-- Restrictive: on top of the policies that already guard these tables. Variants, prices and
-- everything else of a catalogue hang from these rows.
create policy categories_sellers_insert on categories as restrictive for insert to dealer_app
  with check ((select app.current_business_sells()));
create policy products_sellers_insert on products as restrictive for insert to dealer_app
  with check ((select app.current_business_sells()));
create policy import_jobs_sellers_insert on import_jobs as restrictive for insert to dealer_app
  with check ((select app.current_business_sells()));
create policy price_lists_sellers_insert on price_lists as restrictive for insert to dealer_app
  with check ((select app.current_business_sells()));

-- Storage: logos and banners (0005), product and category photos (0008).
create or replace function dealer_storage.can_manage_logos(folder text) returns boolean
  language sql stable security definer
  set search_path = ''
  as $$
    select case
      when folder ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then exists (
        select 1
        from public.memberships m
        join public.businesses b on b.id = m.business_id
        where m.business_id = folder::uuid
          and m.user_id = auth.uid()
          and m.role = 'owner'
          and b.status = 'active'
          and b.store_state <> 'none'
      )
      else false
    end
  $$;

create or replace function dealer_storage.can_manage_product_images(business_folder text, item_folder text)
  returns boolean
  language sql stable security definer
  set search_path = ''
  as $$
    select case
      when business_folder ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and (
          item_folder = 'categories'
          or item_folder ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        )
      then exists (
        select 1
        from public.memberships m
        join public.businesses b on b.id = m.business_id
        where m.business_id = business_folder::uuid
          and m.user_id = auth.uid()
          and b.status = 'active'
          and b.store_state <> 'none'
      )
      and (
        item_folder = 'categories'
        or exists (
          select 1 from public.products p
          where p.business_id = business_folder::uuid and p.id = item_folder::uuid
        )
      )
      else false
    end
  $$;

-- Opening a store -------------------------------------------------------------------
-- The owner asks DEALER to open the store. Returns 'requested', 'unchanged' (already waiting
-- or open), 'whatsapp' or 'products' (what is missing), 'limited' (three times a day), or
-- null when the caller may not ask.
create or replace function app.request_store_opening() returns text
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  declare
    target public.businesses%rowtype;
  begin
    if not app.is_current_owner() then return null; end if;
    select * into target from public.businesses b
      where b.id = app.current_business_id() for update;
    if not found or target.store_state = 'none' then return null; end if;
    if target.store_state in ('waiting', 'open') then return 'unchanged'; end if;
    if target.whatsapp = '' then return 'whatsapp'; end if;
    if not exists (
      select 1 from public.products p where p.business_id = target.id and p.status = 'active'
    ) then
      return 'products';
    end if;
    if not app.hit_rate_limit('store-opening:' || target.id::text, 3, 86400) then
      return 'limited';
    end if;
    update public.businesses b
      set store_state = 'waiting', store_requested_at = now(), store_decided_at = null,
        store_message = null
      where b.id = target.id;
    return 'requested';
  end
  $$;

alter table audit_log drop constraint audit_log_action_check;
alter table audit_log add constraint audit_log_action_check check (action in (
  'business_suspended', 'business_restored', 'store_opened', 'store_declined', 'store_closed'
));

-- A super admin opens or declines a waiting store, or closes an open one, and the audit log
-- keeps who and why. The note goes to the seller; it is needed to decline or close. Returns
-- 'changed', 'unchanged' (the store is not in a state this applies to) or 'missing'.
create or replace function app.admin_decide_store(
  target_business uuid, decision text, note text
) returns text
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  declare
    was text;
    message constant text := nullif(btrim(note), '');
  begin
    perform app.require_super_admin();
    if decision is null or decision not in ('open', 'declined', 'closed') then
      raise exception 'invalid decision' using errcode = '22023';
    end if;
    if decision <> 'open' and message is null then
      raise exception 'a message is needed' using errcode = '22023';
    end if;
    select b.store_state into was from public.businesses b
      where b.id = target_business for update;
    if was is null then return 'missing'; end if;
    if was <> (case decision when 'closed' then 'open' else 'waiting' end) then
      return 'unchanged';
    end if;
    update public.businesses b
      set store_state = decision, store_decided_at = now(),
        store_message = case when decision <> 'open' then message end
      where b.id = target_business;
    insert into public.audit_log (business_id, actor_user_id, action, reason)
    values (
      target_business, app.current_user_id(),
      case decision when 'open' then 'store_opened' when 'declined' then 'store_declined'
        else 'store_closed' end,
      coalesce(message, 'Opened after the owner asked.')
    );
    return 'changed';
  end
  $$;

-- Invites the Google account with this email to set up one store. Returns 'invited',
-- 'already' (an unused invitation exists) or 'invalid'.
create or replace function app.admin_invite_seller(seller_email text) returns text
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  declare
    address constant text := lower(btrim(seller_email));
  begin
    perform app.require_super_admin();
    insert into public.seller_invitations (email, invited_by)
    values (address, app.current_user_id())
    on conflict (email) where used_at is null and withdrawn_at is null do nothing;
    return case when found then 'invited' else 'already' end;
  exception when check_violation or not_null_violation then
    return 'invalid';
  end
  $$;

-- Withdraws an unused invitation. False when it was used, withdrawn or never existed.
create or replace function app.admin_withdraw_invitation(invitation uuid) returns boolean
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  begin
    perform app.require_super_admin();
    update public.seller_invitations i
      set withdrawn_at = now(), withdrawn_by = app.current_user_id()
      where i.id = invitation and i.used_at is null and i.withdrawn_at is null;
    return found;
  end
  $$;

-- Invitations, unused ones first, then newest first.
create or replace function app.admin_seller_invitations(page_size integer, page_offset integer)
  returns table (
    id uuid, email text, created_at timestamptz, withdrawn_at timestamptz, used_at timestamptz,
    business_id uuid, business_name text, total bigint
  )
  language plpgsql stable security definer
  set search_path = ''
  as $$
  begin
    perform app.require_platform_admin();
    return query
      select i.id, i.email, i.created_at, i.withdrawn_at, i.used_at, b.id, b.name, count(*) over ()
      from public.seller_invitations i
      left join public.businesses b on b.id = i.used_for
      order by (i.used_at is null and i.withdrawn_at is null) desc, i.created_at desc, i.id
      limit least(greatest(coalesce(page_size, 25), 1), 100)
      offset greatest(coalesce(page_offset, 0), 0);
  end
  $$;

-- Who may see a store -----------------------------------------------------------------
-- Everyone: an open store of an active business. Everything public finds its store here:
-- pages, checkout, trade prices, price requests and visit counts.
create or replace function app.store_id_for_slug(store_slug text) returns uuid
  language sql stable security definer
  set search_path = ''
  as $$
    select b.id from public.businesses b
    where b.slug = lower(store_slug) and b.status = 'active' and b.store_state = 'open'
  $$;

-- Whether the person in app.preview_user_id may look at this store before it opens: its own
-- team, or a platform admin while it waits for an answer, in a two-step session with their
-- approved authenticator (app.session_id). Internal.
create or replace function app.may_preview_store(target_business uuid) returns boolean
  language sql stable security definer
  set search_path = ''
  as $$
    select exists (
      select 1 from public.businesses b
      where b.id = target_business and b.status = 'active' and b.store_state <> 'none'
        and (
          exists (
            select 1 from public.memberships m
            where m.business_id = b.id
              and m.user_id = nullif(current_setting('app.preview_user_id', true), '')::uuid
          )
          or (b.store_state = 'waiting' and exists (
            select 1 from public.platform_admins a
            join auth.sessions s on s.user_id = a.user_id and s.factor_id = a.authenticator_id
            where a.user_id = nullif(current_setting('app.preview_user_id', true), '')::uuid
              and s.id = nullif(current_setting('app.session_id', true), '')::uuid
              and s.aal::text = 'aal2'
              -- As in app.my_admin_level: no other finished authenticator on the account.
              and (
                select array_agg(f.id) from auth.mfa_factors f
                where f.user_id = a.user_id and f.status::text = 'verified'
              ) = array[a.authenticator_id]
          ))
        )
    )
  $$;

-- The store at an address for someone who may preview it, or null. It only finds the
-- store: ordering and price requests use app.store_id_for_slug and stay refused.
create or replace function app.preview_store_id(store_slug text) returns uuid
  language sql stable security definer
  set search_path = ''
  as $$
    select b.id from public.businesses b
    where b.slug = lower(store_slug) and app.may_preview_store(b.id)
  $$;

create or replace function app.current_store_id() returns uuid
  language sql stable security definer
  set search_path = ''
  as $$
    select b.id from public.businesses b
    where b.id = app.setting_store_id() and b.status = 'active'
      and app.setting_business_id() is null and app.current_user_id() is null
      and (b.store_state = 'open' or app.may_preview_store(b.id))
  $$;

-- A preview is never a visit. Checked by a trigger, whatever function writes the event.
create or replace function app.refuse_preview_events() returns trigger
  language plpgsql
  set search_path = ''
  as $$
  begin
    if nullif(current_setting('app.preview_user_id', true), '') is not null then return null; end if;
    return new;
  end
  $$;
create trigger analytics_events_no_preview before insert on analytics_events
  for each row execute function app.refuse_preview_events();

-- Lists that now say more. Their columns change, so they are replaced; every old column
-- keeps its name, so the app that was live before still reads them.
drop function app.my_businesses();
create function app.my_businesses()
  returns table (id uuid, slug text, name text, role text, status text, store_state text)
  language sql stable security definer
  set search_path = ''
  as $$
    select b.id, b.slug, b.name, m.role, b.status, b.store_state
    from public.memberships m
    join public.businesses b on b.id = m.business_id
    where m.user_id = app.current_user_id()
    order by lower(b.name), b.id
  $$;

drop function app.trade_buyers();
-- With the WhatsApp number while a request waits or access is approved, so a seller can
-- check who asks; '' after it ends. The buyer is told so.
create function app.trade_buyers()
  returns table (id uuid, name text, business_type text, city text, whatsapp text)
  language sql stable security definer
  set search_path = ''
  as $$
    select b.id, b.name, b.business_type, b.city,
      case when t.status in ('requested', 'approved') then b.whatsapp else '' end
    from public.trade_access t
    join public.businesses b on b.id = t.buyer_business_id
    where t.business_id = app.current_business_id()
      and app.is_current_owner()
  $$;

drop function app.admin_businesses(text, text, integer, integer);
-- `only_status` 'waiting' lists stores waiting for an answer, longest wait first.
create function app.admin_businesses(
  search text, only_status text, page_size integer, page_offset integer
) returns table (
    id uuid, slug text, name text, status text, created_at timestamptz,
    owner_name text, owner_email text, products bigint, recent_orders bigint, total bigint,
    store_state text, store_requested_at timestamptz
  )
  language plpgsql stable security definer
  set search_path = ''
  as $$
  begin
    perform app.require_platform_admin();
    return query
      with page as (
        select b.id, b.slug, b.name, b.status, b.created_at, count(*) over () as total,
          b.store_state, b.store_requested_at
        from public.businesses b
        where (only_status is null or b.status = only_status
            or (only_status = 'waiting' and b.status = 'active' and b.store_state = 'waiting'))
          and app.admin_business_matches(b, search)
        order by case when only_status = 'waiting' then b.store_requested_at end,
          b.created_at desc, b.id
        limit least(greatest(coalesce(page_size, 25), 1), 100)
        offset greatest(coalesce(page_offset, 0), 0)
      )
      select p.id, p.slug, p.name, p.status, p.created_at, o.name, o.email,
        (select count(*) from public.products x where x.business_id = p.id),
        (select count(*) from public.orders x
          where x.business_id = p.id and x.submitted_at >= now() - interval '30 days'),
        p.total, p.store_state, p.store_requested_at
      from page p
      -- The first owner; the detail page lists everyone.
      left join lateral (
        select u.name, u.email from public.memberships m
        join public.users u on u.id = m.user_id
        where m.business_id = p.id and m.role = 'owner'
        order by m.created_at, m.id limit 1
      ) o on true
      order by case when only_status = 'waiting' then p.store_requested_at end,
        p.created_at desc, p.id;
  end
  $$;

drop function app.admin_business_counts(text);
create function app.admin_business_counts(search text)
  returns table (active bigint, suspended bigint, waiting bigint)
  language plpgsql stable security definer
  set search_path = ''
  as $$
  begin
    perform app.require_platform_admin();
    return query
      select count(*) filter (where b.status = 'active'),
        count(*) filter (where b.status = 'suspended'),
        count(*) filter (where b.status = 'active' and b.store_state = 'waiting')
      from public.businesses b where app.admin_business_matches(b, search);
  end
  $$;

drop function app.admin_business(uuid);
create function app.admin_business(target_business uuid)
  returns table (
    id uuid, slug text, name text, business_type text, city text, status text,
    created_at timestamptz, products bigint, orders bigint, bills bigint,
    last_order_at timestamptz, whatsapp text, store_state text,
    store_requested_at timestamptz, store_decided_at timestamptz, store_message text
  )
  language plpgsql stable security definer
  set search_path = ''
  as $$
  begin
    perform app.require_platform_admin();
    return query
      select b.id, b.slug, b.name, b.business_type, b.city, b.status, b.created_at,
        (select count(*) from public.products x where x.business_id = b.id),
        (select count(*) from public.orders x where x.business_id = b.id),
        (select count(*) from public.bills x where x.business_id = b.id),
        (select max(x.submitted_at) from public.orders x where x.business_id = b.id),
        b.whatsapp, b.store_state, b.store_requested_at, b.store_decided_at, b.store_message
      from public.businesses b where b.id = target_business;
  end
  $$;

-- Rights: the app role may call what the screens use, nothing else. ----------------------
do $$
declare
  fn text;
  other_role text;
  internal constant text[] := array[
    'app.my_google_emails()', 'app.use_seller_invitation(uuid)',
    'app.add_business(text, text, text, text, text, text)', 'app.may_preview_store(uuid)',
    'app.refuse_preview_events()'
  ];
  callable constant text[] := array[
    'app.may_set_up_store()', 'app.create_business(text, text, text, text, text)',
    'app.create_buying_business(text, text, text)', 'app.start_selling(text, text)',
    'app.current_business_sells()', 'app.request_store_opening()',
    'app.admin_decide_store(uuid, text, text)', 'app.admin_invite_seller(text)',
    'app.admin_withdraw_invitation(uuid)', 'app.admin_seller_invitations(integer, integer)',
    'app.preview_store_id(text)', 'app.my_businesses()', 'app.trade_buyers()',
    'app.admin_businesses(text, text, integer, integer)', 'app.admin_business_counts(text)',
    'app.admin_business(uuid)'
  ];
begin
  revoke all on public.seller_invitations from public;
  foreach fn in array internal || callable loop
    execute format('revoke execute on function %s from public', fn);
  end loop;
  foreach other_role in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = other_role) then
      execute format('revoke all on public.seller_invitations from %I', other_role);
      foreach fn in array internal || callable loop
        execute format('revoke execute on function %s from %I', fn, other_role);
      end loop;
    end if;
  end loop;
  foreach fn in array callable loop
    execute format('grant execute on function %s to dealer_app', fn);
  end loop;

  if not has_table_privilege(current_user, 'auth.identities', 'select') then
    raise exception 'The migration role cannot read auth.identities';
  end if;

  -- They read tables with forced row-level security (as in 0001 and 0014).
  if exists (
    select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid = any ((internal || callable)::regprocedure[]) and not (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
  end if;
end
$$;

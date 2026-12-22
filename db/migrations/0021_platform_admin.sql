-- 0021 Platform admin (docs/specs/M6-launch.md, ticket 2; decision 0013; needs
-- approval for dealer-dev)
--
-- DEALER staff find, suspend and restore businesses only through the definer
-- functions below. Each one refuses a caller who is not in platform_admins and
-- returns only what its screen shows: never prices, orders or customers. The app
-- role has no access to either table. The app also requires two-step sign-in
-- before it calls any of them (withAdmin in src/lib/tenancy.ts).

-- Who is DEALER staff. Changed only by hand or by a migration, never by the app.
-- No business_id: it is about people, not a business (docs/rules/tenancy.md, rule 1).
create table platform_admins (
  user_id uuid primary key references users (id) on delete cascade,
  added_at timestamptz not null default now()
);

-- What platform admins did. Rows are only ever added.
create table audit_log (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id),
  actor_user_id uuid not null references users (id),
  action text not null check (action in ('business_suspended', 'business_restored')),
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  -- The clock, not the transaction's start: the status change holds the business's
  -- row lock, so the times follow the real order of changes.
  occurred_at timestamptz not null default clock_timestamp()
);
create index audit_log_business_idx on audit_log (business_id, occurred_at desc);
create index audit_log_time_idx on audit_log (occurred_at desc);

-- No policies and no grants: only the definer functions touch these tables.
alter table platform_admins enable row level security;
alter table platform_admins force row level security;
alter table audit_log enable row level security;
alter table audit_log force row level security;

-- Audit rows never change, even for a role that could reach the table.
create or replace function app.keep_audit_log() returns trigger
  language plpgsql
  set search_path = ''
  as $$ begin raise exception 'audit_log is append-only' using errcode = '42501'; end $$;
create trigger audit_log_append_only before update or delete or truncate on audit_log
  for each statement execute function app.keep_audit_log();

-- Whether the person in app.user_id is a platform admin. Says nothing about others.
create or replace function app.is_platform_admin() returns boolean
  language sql stable security definer
  set search_path = ''
  as $$
    select exists (
      select 1 from public.platform_admins a where a.user_id = app.current_user_id()
    )
  $$;

create or replace function app.require_platform_admin() returns void
  language plpgsql stable security definer
  set search_path = ''
  as $$
  begin
    if not app.is_platform_admin() then
      raise exception 'not a platform admin' using errcode = '42501';
    end if;
    -- Set by withAdmin after it checks the session. Catches code that forgets to.
    if current_setting('app.two_step', true) is distinct from 'on' then
      raise exception 'two-step sign-in required' using errcode = '42501';
    end if;
  end
  $$;

-- Whether a business matches the search: part of its name or address, or of an
-- owner's email. An empty search matches all. Internal.
create or replace function app.admin_business_matches(target public.businesses, search text)
  returns boolean
  language sql stable security definer
  set search_path = ''
  as $$
    select coalesce(btrim(search), '') = ''
      or position(lower(btrim(search)) in lower(target.name)) > 0
      or position(lower(btrim(search)) in target.slug) > 0
      or exists (
        select 1 from public.memberships m join public.users u on u.id = m.user_id
        where m.business_id = target.id and m.role = 'owner'
          and position(lower(btrim(search)) in lower(u.email)) > 0
      )
  $$;

-- Businesses, newest first. `only_status` null means all. `total` counts every match.
create or replace function app.admin_businesses(
  search text, only_status text, page_size integer, page_offset integer
) returns table (
    id uuid, slug text, name text, status text, created_at timestamptz,
    owner_name text, owner_email text, products bigint, recent_orders bigint, total bigint
  )
  language plpgsql stable security definer
  set search_path = ''
  as $$
  begin
    perform app.require_platform_admin();
    return query
      with page as (
        select b.id, b.slug, b.name, b.status, b.created_at, count(*) over () as total
        from public.businesses b
        where (only_status is null or b.status = only_status)
          and app.admin_business_matches(b, search)
        order by b.created_at desc, b.id
        limit least(greatest(coalesce(page_size, 25), 1), 100)
        offset greatest(coalesce(page_offset, 0), 0)
      )
      select p.id, p.slug, p.name, p.status, p.created_at, o.name, o.email,
        (select count(*) from public.products x where x.business_id = p.id),
        (select count(*) from public.orders x
          where x.business_id = p.id and x.submitted_at >= now() - interval '30 days'),
        p.total
      from page p
      -- The first owner; the detail page lists everyone.
      left join lateral (
        select u.name, u.email from public.memberships m
        join public.users u on u.id = m.user_id
        where m.business_id = p.id and m.role = 'owner'
        order by m.created_at, m.id limit 1
      ) o on true
      order by p.created_at desc, p.id;
  end
  $$;

-- Matches per status, for the tabs.
create or replace function app.admin_business_counts(search text)
  returns table (active bigint, suspended bigint)
  language plpgsql stable security definer
  set search_path = ''
  as $$
  begin
    perform app.require_platform_admin();
    return query
      select count(*) filter (where b.status = 'active'),
        count(*) filter (where b.status = 'suspended')
      from public.businesses b where app.admin_business_matches(b, search);
  end
  $$;

create or replace function app.admin_business(target_business uuid)
  returns table (
    id uuid, slug text, name text, business_type text, city text, status text,
    created_at timestamptz, products bigint, orders bigint, bills bigint,
    last_order_at timestamptz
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
        (select max(x.submitted_at) from public.orders x where x.business_id = b.id)
      from public.businesses b where b.id = target_business;
  end
  $$;

create or replace function app.admin_business_members(target_business uuid)
  returns table (user_id uuid, name text, email text, role text)
  language plpgsql stable security definer
  set search_path = ''
  as $$
  begin
    perform app.require_platform_admin();
    return query
      select u.id, u.name, u.email, m.role
      from public.memberships m join public.users u on u.id = m.user_id
      where m.business_id = target_business
      order by (m.role = 'owner') desc, m.created_at, m.id;
  end
  $$;

-- Suspends or restores a business and records who did it and why, together.
-- Returns 'changed', 'unchanged' (it already has that status; nothing is recorded)
-- or 'missing'.
create or replace function app.admin_set_business_status(
  target_business uuid, new_status text, change_reason text
) returns text
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  declare
    was text;
  begin
    perform app.require_platform_admin();
    if new_status is null or new_status not in ('active', 'suspended') then
      raise exception 'invalid status' using errcode = '22023';
    end if;
    select b.status into was from public.businesses b where b.id = target_business for update;
    if was is null then return 'missing'; end if;
    if was = new_status then return 'unchanged'; end if;
    update public.businesses b set status = new_status where b.id = target_business;
    insert into public.audit_log (business_id, actor_user_id, action, reason)
    values (
      target_business, app.current_user_id(),
      case new_status when 'suspended' then 'business_suspended' else 'business_restored' end,
      btrim(change_reason)
    );
    return 'changed';
  end
  $$;

-- Newest first; `only_business` null means every business.
create or replace function app.admin_audit_log(
  only_business uuid, page_size integer, page_offset integer
) returns table (
    id uuid, occurred_at timestamptz, actor_name text, actor_email text,
    business_id uuid, business_name text, action text, reason text, total bigint
  )
  language plpgsql stable security definer
  set search_path = ''
  as $$
  begin
    perform app.require_platform_admin();
    return query
      select l.id, l.occurred_at, u.name, u.email, b.id, b.name, l.action, l.reason,
        count(*) over ()
      from public.audit_log l
      join public.users u on u.id = l.actor_user_id
      join public.businesses b on b.id = l.business_id
      where only_business is null or l.business_id = only_business
      order by l.occurred_at desc, l.id
      limit least(greatest(coalesce(page_size, 25), 1), 100)
      offset greatest(coalesce(page_offset, 0), 0);
  end
  $$;

-- Rights: the app role may call the functions the screens use, nothing else.
do $$
declare
  fn text;
  table_name text;
  other_role text;
  internal constant text[] := array[
    'app.keep_audit_log()', 'app.require_platform_admin()',
    'app.admin_business_matches(public.businesses, text)'
  ];
  callable constant text[] := array[
    'app.is_platform_admin()', 'app.admin_businesses(text, text, integer, integer)',
    'app.admin_business_counts(text)', 'app.admin_business(uuid)',
    'app.admin_business_members(uuid)', 'app.admin_set_business_status(uuid, text, text)',
    'app.admin_audit_log(uuid, integer, integer)'
  ];
begin
  foreach table_name in array array['platform_admins', 'audit_log'] loop
    execute format('revoke all on public.%I from public', table_name);
  end loop;
  foreach fn in array internal || callable loop
    execute format('revoke execute on function %s from public', fn);
  end loop;
  foreach other_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = other_role) then
      foreach table_name in array array['platform_admins', 'audit_log'] loop
        execute format('revoke all on public.%I from %I', table_name, other_role);
      end loop;
      foreach fn in array internal || callable loop
        execute format('revoke execute on function %s from %I', fn, other_role);
      end loop;
    end if;
  end loop;
  foreach fn in array callable loop
    execute format('grant execute on function %s to dealer_app', fn);
  end loop;

  -- They read tables with forced row-level security (as in 0001 and 0014).
  if exists (
    select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid = any ((internal || callable)::regprocedure[]) and not (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
  end if;
end
$$;

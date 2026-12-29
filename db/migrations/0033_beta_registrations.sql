-- 0033 Beta registrations (decision 0044; needs approval before it is applied to the live
-- database)
--
-- People who ask to join the beta on /beta. Registering makes no account and invites nobody.
-- No business_id: a registration is written before any business exists (docs/rules/tenancy.md,
-- rule 1). RLS on, no grants: only the functions below reach these tables. Everything is new,
-- so the app that was live before keeps working. It can all be dropped when the beta ends.

set local lock_timeout = '5s';

-- /beta becomes DEALER's own page. A store with that address would disappear behind it.
do $$
begin
  if exists (select 1 from businesses where slug = 'beta') then
    raise exception 'A business uses the address "beta": choose another address for the page';
  end if;
end
$$;
insert into app.reserved_slugs (slug) values ('beta') on conflict do nothing;

-- The page itself: one row. A null text means the words in the code.
create table beta_page (
  id boolean primary key default true check (id),
  is_open boolean not null default true,
  heading text check (char_length(btrim(heading)) between 1 and 80),
  intro text check (char_length(btrim(intro)) between 1 and 300),
  thanks text check (char_length(btrim(thanks)) between 1 and 300)
);
insert into beta_page default values;

create table beta_registrations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  business_name text not null check (char_length(btrim(business_name)) between 1 and 120),
  whatsapp text not null unique check (whatsapp ~ '^\+[1-9][0-9]{7,14}$'),
  city text not null check (char_length(btrim(city)) between 1 and 80),
  wants text not null check (wants in ('sell', 'buy', 'both')),
  business_type text check (business_type in (
    'importer', 'wholesaler', 'distributor', 'manufacturer', 'retailer', 'other'
  )),
  status text not null default 'new' check (status in (
    'new', 'contacted', 'approved', 'invited', 'onboarded', 'declined'
  )),
  created_at timestamptz not null default now(),
  -- The same number sent again: the first details stay, because anyone can type any number.
  times_sent integer not null default 1,
  last_sent_at timestamptz not null default now()
);
create index beta_registrations_time_idx on beta_registrations (created_at desc);

-- What admins did, without personal details, so it can stay after a registration is removed.
create table beta_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid not null references users (id),
  action text not null check (action in ('status', 'removed', 'exported', 'page')),
  registration_id uuid,
  detail text not null default '',
  occurred_at timestamptz not null default clock_timestamp()
);
create index beta_log_actor_idx on beta_log (actor_user_id);
create trigger beta_log_append_only before update or delete or truncate on beta_log
  for each statement execute function app.keep_audit_log();
alter table beta_log enable always trigger beta_log_append_only;

alter table beta_page enable row level security;
alter table beta_page force row level security;
alter table beta_registrations enable row level security;
alter table beta_registrations force row level security;
alter table beta_log enable row level security;
alter table beta_log force row level security;

-- For everyone ----------------------------------------------------------------------
create or replace function app.beta_page()
  returns table (is_open boolean, heading text, intro text, thanks text)
  language sql stable security definer
  set search_path = ''
  as $$ select p.is_open, p.heading, p.intro, p.thanks from public.beta_page p $$;

-- Saves a registration. Returns 'registered', 'closed' or 'limited'. A number that is already
-- registered gets the same answer, so nobody learns who registered.
create or replace function app.register_for_beta(
  p_name text, p_business_name text, p_whatsapp text, p_city text, p_wants text,
  p_business_type text
) returns text
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  begin
    if not (select p.is_open from public.beta_page p) then return 'closed'; end if;
    -- For everyone together: a flood stops here even if it passes the check for people. High
    -- enough that one person can't easily close the form for the rest.
    if not app.hit_rate_limit('beta-registration', 1000, 3600) then return 'limited'; end if;
    insert into public.beta_registrations as r
      (name, business_name, whatsapp, city, wants, business_type)
    values (
      btrim(p_name), btrim(p_business_name), p_whatsapp, btrim(p_city), p_wants, p_business_type
    )
    on conflict (whatsapp) do update
      set times_sent = least(r.times_sent + 1, 1000), last_sent_at = now();
    return 'registered';
  end
  $$;

-- For admins ------------------------------------------------------------------------
-- Whether a registration fits the filters; null or '' leaves one out. Days are days in
-- Sri Lanka, as on the admin pages. Internal.
create or replace function app.beta_registration_matches(
  r public.beta_registrations, search text, only_city text, only_type text, only_wants text,
  from_day date, to_day date
) returns boolean
  language sql stable security definer
  set search_path = ''
  as $$
    select (
        coalesce(btrim(search), '') = ''
        or position(lower(btrim(search)) in lower(r.name)) > 0
        or position(lower(btrim(search)) in lower(r.business_name)) > 0
        or position(lower(btrim(search)) in lower(r.city)) > 0
        -- 077 123 4567 finds +94771234567.
        or (
          btrim(search) ~ '^[+0-9 ()-]+$'
          and char_length(ltrim(regexp_replace(search, '[^0-9]', '', 'g'), '0')) >= 3
          and position(ltrim(regexp_replace(search, '[^0-9]', '', 'g'), '0') in r.whatsapp) > 0
        )
      )
      and (coalesce(only_city, '') = '' or lower(r.city) = lower(only_city))
      and (coalesce(only_type, '') = '' or r.business_type = only_type)
      -- Someone who wants both counts for either.
      and (coalesce(only_wants, '') = '' or r.wants in (only_wants, 'both'))
      and (from_day is null or (r.created_at at time zone 'Asia/Colombo')::date >= from_day)
      and (to_day is null or (r.created_at at time zone 'Asia/Colombo')::date <= to_day)
  $$;

create or replace function app.admin_beta_registrations(
  search text, only_status text, only_city text, only_type text, only_wants text,
  from_day date, to_day date, page_size integer, page_offset integer
) returns table (
    id uuid, name text, business_name text, whatsapp text, city text, wants text,
    business_type text, status text, created_at timestamptz, times_sent integer,
    last_sent_at timestamptz
  )
  language plpgsql stable security definer
  set search_path = ''
  as $$
  begin
    perform app.require_platform_admin();
    return query
      select r.id, r.name, r.business_name, r.whatsapp, r.city, r.wants, r.business_type,
        r.status, r.created_at, r.times_sent, r.last_sent_at
      from public.beta_registrations r
      where (only_status is null or r.status = only_status)
        and app.beta_registration_matches(
          r, search, only_city, only_type, only_wants, from_day, to_day)
      order by r.created_at desc, r.id
      limit least(greatest(coalesce(page_size, 25), 1), 100)
      offset greatest(coalesce(page_offset, 0), 0);
  end
  $$;

-- How many registrations fit the filters in each status, for the tabs.
create or replace function app.admin_beta_counts(
  search text, only_city text, only_type text, only_wants text, from_day date, to_day date
) returns table (status text, registrations bigint)
  language plpgsql stable security definer
  set search_path = ''
  as $$
  begin
    perform app.require_platform_admin();
    return query
      select r.status, count(*) from public.beta_registrations r
      where app.beta_registration_matches(
        r, search, only_city, only_type, only_wants, from_day, to_day)
      group by r.status;
  end
  $$;

-- The cities people registered from, for the filter. One spelling of each.
create or replace function app.admin_beta_cities() returns table (city text)
  language plpgsql stable security definer
  set search_path = ''
  as $$
  begin
    perform app.require_platform_admin();
    return query
      select min(r.city) from public.beta_registrations r group by lower(r.city)
      order by lower(min(r.city));
  end
  $$;

-- Every match for a file, at most 5,000. Super admins only, and it is logged.
create or replace function app.admin_export_beta_registrations(
  search text, only_status text, only_city text, only_type text, only_wants text,
  from_day date, to_day date
) returns setof public.beta_registrations
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  declare
    exported bigint;
  begin
    perform app.require_super_admin();
    return query
      select r.* from public.beta_registrations r
      where (only_status is null or r.status = only_status)
        and app.beta_registration_matches(
          r, search, only_city, only_type, only_wants, from_day, to_day)
      order by r.created_at desc, r.id
      limit 5000;
    get diagnostics exported = row_count;
    insert into public.beta_log (actor_user_id, action, detail)
    -- At the limit the app gives no file and asks for filters.
    values (app.current_user_id(), 'exported',
      case when exported < 5000 then exported::text else 'refused: too many' end);
  end
  $$;

-- Returns 'changed', 'unchanged' or 'missing'.
create or replace function app.admin_set_beta_status(registration uuid, new_status text)
  returns text
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  declare
    was text;
  begin
    perform app.require_super_admin();
    select r.status into was from public.beta_registrations r where r.id = registration for update;
    if was is null then return 'missing'; end if;
    if was = new_status then return 'unchanged'; end if;
    update public.beta_registrations r set status = new_status where r.id = registration;
    insert into public.beta_log (actor_user_id, action, registration_id, detail)
    values (app.current_user_id(), 'status', registration, was || ' to ' || new_status);
    return 'changed';
  end
  $$;

-- Deletes someone's details for good, for example when they ask. False when already gone.
create or replace function app.admin_remove_beta_registration(registration uuid) returns boolean
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  begin
    perform app.require_super_admin();
    delete from public.beta_registrations r where r.id = registration;
    if not found then return false; end if;
    insert into public.beta_log (actor_user_id, action, registration_id)
    values (app.current_user_id(), 'removed', registration);
    return true;
  end
  $$;

-- Opens or closes registration.
create or replace function app.admin_open_beta_page(new_open boolean) returns void
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  begin
    perform app.require_super_admin();
    update public.beta_page set is_open = new_open;
    insert into public.beta_log (actor_user_id, action, detail)
    values (app.current_user_id(), 'page', case when new_open then 'opened' else 'closed' end);
  end
  $$;

-- Changes the words; null or '' goes back to the words in the code.
create or replace function app.admin_write_beta_page(
  new_heading text, new_intro text, new_thanks text
) returns void
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  begin
    perform app.require_super_admin();
    update public.beta_page set heading = nullif(btrim(new_heading), ''),
      intro = nullif(btrim(new_intro), ''), thanks = nullif(btrim(new_thanks), '');
    insert into public.beta_log (actor_user_id, action, detail)
    -- DEALER's own words, kept so that what stood on the page can be found later.
    values (app.current_user_id(), 'page', concat_ws(' | ', 'text',
      nullif(btrim(new_heading), ''), nullif(btrim(new_intro), ''), nullif(btrim(new_thanks), '')));
  end
  $$;

-- Rights: the app role may call what the screens use, nothing else. ----------------------
do $$
declare
  fn text;
  other_role text;
  internal constant text[] := array[
    'app.beta_registration_matches(public.beta_registrations, text, text, text, text, date, date)'
  ];
  callable constant text[] := array[
    'app.beta_page()', 'app.register_for_beta(text, text, text, text, text, text)',
    'app.admin_beta_registrations(text, text, text, text, text, date, date, integer, integer)',
    'app.admin_beta_counts(text, text, text, text, date, date)', 'app.admin_beta_cities()',
    'app.admin_export_beta_registrations(text, text, text, text, text, date, date)',
    'app.admin_set_beta_status(uuid, text)', 'app.admin_remove_beta_registration(uuid)',
    'app.admin_open_beta_page(boolean)', 'app.admin_write_beta_page(text, text, text)'
  ];
begin
  revoke all on public.beta_page, public.beta_registrations, public.beta_log from public;
  foreach fn in array internal || callable loop
    execute format('revoke execute on function %s from public', fn);
  end loop;
  foreach other_role in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = other_role) then
      execute format(
        'revoke all on public.beta_page, public.beta_registrations, public.beta_log from %I',
        other_role
      );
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

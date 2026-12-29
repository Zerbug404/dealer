-- 0035 The Google email on a beta registration (decision 0044; needs approval before it is
-- applied to the live database)
--
-- Registrations from before stay as they are, without an email. The app that was live before
-- keeps working: it still calls app.register_for_beta with six details, and reads the columns
-- it knows by name. Drop that six-detail function once no older version can come back.

set local lock_timeout = '5s';

-- What the person typed; nobody has proved that the address is theirs.
alter table beta_registrations add column email text
  constraint beta_registrations_email_check check (
    email = lower(btrim(email)) and char_length(email) <= 254
    and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  );

-- As in 0033, with the email. A number that is already registered keeps its first details, the
-- missing email too: whoever types someone's number must not receive their invitation.
create or replace function app.register_for_beta(
  p_name text, p_business_name text, p_whatsapp text, p_city text, p_wants text,
  p_business_type text, p_email text
) returns text
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  begin
    if p_email is null then raise exception 'email is required'; end if;
    if not (select p.is_open from public.beta_page p) then return 'closed'; end if;
    -- For everyone together: a flood stops here even if it passes the check for people. High
    -- enough that one person can't easily close the form for the rest.
    if not app.hit_rate_limit('beta-registration', 1000, 3600) then return 'limited'; end if;
    insert into public.beta_registrations as r
      (name, business_name, whatsapp, city, wants, business_type, email)
    values (
      btrim(p_name), btrim(p_business_name), p_whatsapp, btrim(p_city), p_wants, p_business_type,
      p_email
    )
    on conflict (whatsapp) do update
      set times_sent = least(r.times_sent + 1, 1000), last_sent_at = now();
    return 'registered';
  end
  $$;

-- As in 0033; the search also finds an email.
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
        or position(lower(btrim(search)) in coalesce(r.email, '')) > 0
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

-- As in 0033, with the email. A new column in the answer needs a new function.
drop function app.admin_beta_registrations(
  text, text, text, text, text, date, date, integer, integer
);
create function app.admin_beta_registrations(
  search text, only_status text, only_city text, only_type text, only_wants text,
  from_day date, to_day date, page_size integer, page_offset integer
) returns table (
    id uuid, name text, business_name text, whatsapp text, city text, wants text,
    business_type text, status text, created_at timestamptz, times_sent integer,
    last_sent_at timestamptz, email text
  )
  language plpgsql stable security definer
  set search_path = ''
  as $$
  begin
    perform app.require_platform_admin();
    return query
      select r.id, r.name, r.business_name, r.whatsapp, r.city, r.wants, r.business_type,
        r.status, r.created_at, r.times_sent, r.last_sent_at, r.email
      from public.beta_registrations r
      where (only_status is null or r.status = only_status)
        and app.beta_registration_matches(
          r, search, only_city, only_type, only_wants, from_day, to_day)
      order by r.created_at desc, r.id
      limit least(greatest(coalesce(page_size, 25), 1), 100)
      offset greatest(coalesce(page_offset, 0), 0);
  end
  $$;

-- Rights, as in 0033: the app role only.
do $$
declare
  fn text;
  other_role text;
  callable constant text[] := array[
    'app.register_for_beta(text, text, text, text, text, text, text)',
    'app.admin_beta_registrations(text, text, text, text, text, date, date, integer, integer)'
  ];
begin
  foreach fn in array callable loop
    execute format('revoke execute on function %s from public', fn);
    foreach other_role in array array['anon', 'authenticated', 'service_role'] loop
      if exists (select 1 from pg_roles where rolname = other_role) then
        execute format('revoke execute on function %s from %I', fn, other_role);
      end if;
    end loop;
    execute format('grant execute on function %s to dealer_app', fn);
  end loop;

  if exists (
    select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid = any (callable::regprocedure[]) and not (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
  end if;
end
$$;

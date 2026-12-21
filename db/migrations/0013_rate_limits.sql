-- M3 ticket 6: a shared rate limiter in Postgres (decision 0010).
-- Counters per key and fixed window. Nothing reads the table except
-- app.hit_rate_limit, which counts one hit and says whether it is allowed.
-- Keys name an action and an anonymous id, never personal data.

create table rate_limits (
  key text not null check (char_length(key) between 1 and 200),
  window_start timestamptz not null,
  -- Seconds the window lasts, so cleanup knows when it ended.
  window_seconds integer not null check (window_seconds between 1 and 86400),
  count integer not null default 1 check (count >= 0),
  -- A key used with two window lengths keeps two counters.
  primary key (key, window_start, window_seconds)
);
create index rate_limits_window_start_idx on rate_limits (window_start);

-- No policies and no grants: only the definer function below touches it.
alter table rate_limits enable row level security;
alter table rate_limits force row level security;
revoke all on rate_limits from public;

do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on rate_limits from %I', api_role);
    end if;
  end loop;
end
$$;

-- Counts one hit for `hit_key` in the current window of `window_length` seconds and
-- returns true while the window holds at most `max_hits` hits. Also removes up
-- to 100 windows, of any key, that ended more than a day ago, so the table never
-- holds more than about a day of counters.
create or replace function app.hit_rate_limit(
  hit_key text, max_hits integer, window_length integer
) returns boolean
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  declare
    started timestamptz;
    hits integer;
  begin
    if hit_key is null or char_length(hit_key) not between 1 and 200
      or max_hits is null or max_hits < 1
      or window_length is null or window_length not between 1 and 86400 then
      raise exception 'invalid rate limit' using errcode = '22023';
    end if;
    started := to_timestamp(
      floor(extract(epoch from now()) / window_length) * window_length
    );

    delete from public.rate_limits r
    where (r.key, r.window_start, r.window_seconds) in (
      select o.key, o.window_start, o.window_seconds from public.rate_limits o
      -- The first condition lets the index stop early (windows last at most a day).
      where o.window_start < now() - interval '1 day'
        and o.window_start < now() - interval '1 day' - make_interval(secs => o.window_seconds)
      order by o.window_start
      limit 100
      -- Two calls never wait for, or deadlock on, the same old rows.
      for update skip locked
    );

    insert into public.rate_limits as r (key, window_start, window_seconds, count)
    values (hit_key, started, window_length, 1)
    on conflict (key, window_start, window_seconds)
      -- Refused hits stop counting, so the counter never overflows.
      do update set count = least(r.count + 1, max_hits + 1)
    returning r.count into hits;

    return hits <= max_hits;
  end
  $$;

revoke execute on function app.hit_rate_limit(text, integer, integer) from public;
grant execute on function app.hit_rate_limit(text, integer, integer) to dealer_app;

do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format(
        'revoke execute on function app.hit_rate_limit(text, integer, integer) from %I', api_role
      );
    end if;
  end loop;
end
$$;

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
  primary key (key, window_start)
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

-- Counts one hit for `hit_key` in the current window of `window_seconds` and
-- returns true while the window holds at most `max_hits` hits. Also removes up
-- to 100 windows, of any key, that ended more than a day ago, so the table never
-- holds more than about a day of counters.
create or replace function app.hit_rate_limit(
  hit_key text, max_hits integer, window_seconds integer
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
      or window_seconds is null or window_seconds not between 1 and 86400 then
      raise exception 'invalid rate limit' using errcode = '22023';
    end if;
    started := to_timestamp(
      floor(extract(epoch from now()) / window_seconds) * window_seconds
    );

    delete from public.rate_limits r
    where (r.key, r.window_start) in (
      select o.key, o.window_start from public.rate_limits o
      where o.window_start < now() - interval '1 day' - make_interval(secs => o.window_seconds)
      order by o.window_start
      limit 100
    );

    insert into public.rate_limits as r (key, window_start, window_seconds, count)
    values (hit_key, started, window_seconds, 1)
    on conflict (key, window_start) do update set count = r.count + 1
    returning r.count into hits;

    return hits <= max_hits;
  end
  $$;

revoke execute on function app.hit_rate_limit(text, integer, integer) from public;
grant execute on function app.hit_rate_limit(text, integer, integer) to dealer_app;

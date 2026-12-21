-- M3 ticket 7, part 3: whether a store offers trade prices (docs/specs/M3-pricing.md).
-- Store pages show a quiet "Trade prices available" link when the store has a list
-- besides Retail. Guests cannot read price_lists, so this definer function answers
-- only that yes or no, for the current store context (app.store_id, withStore).

create or replace function app.store_offers_trade() returns boolean
  language sql stable security definer
  set search_path = ''
  as $$
    select exists (
      select 1 from public.price_lists l
      where l.business_id = app.current_store_id() and not l.is_retail
    )
  $$;

do $$
declare
  api_role text;
begin
  revoke execute on function app.store_offers_trade() from public;
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke execute on function app.store_offers_trade() from %I', api_role);
    end if;
  end loop;
  grant execute on function app.store_offers_trade() to dealer_app;
end
$$;

-- Runs as a role not subject to row-level security, like the 0009 store functions.
do $$
begin
  if exists (
    select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid = 'app.store_offers_trade()'::regprocedure and not (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
  end if;
end
$$;

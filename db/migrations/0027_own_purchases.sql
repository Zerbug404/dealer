-- 0027 A person's own purchases (docs/specs/M4-orders.md; needs approval before it is applied
-- to the live database)
--
-- An order placed while signed in records the person (buyer_user_id), and the business when
-- they order for one (source = 'business'). app.my_purchases lists a business's orders. This
-- adds the other list: the orders a person placed for themselves. It adds one function and one
-- index; no order changes, and an order never moves between the two lists.

-- Give up rather than hold up checkouts while the index waits for its lock.
set local lock_timeout = '5s';

create index orders_own_idx on orders (buyer_user_id, submitted_at desc)
  where source = 'guest' and buyer_user_id is not null;

-- The orders the person in app.user_id placed for themselves, newest first, with the same
-- fields as app.my_purchases. The person comes from the session, never from a parameter.
-- source, not buyer_business_id, decides: an order placed for a business that is later
-- removed loses its buyer_business_id but does not become personal.
create or replace function app.my_own_purchases(page_size integer, page_offset integer)
  returns table (
    token text, number bigint, number_prefix text, status text, store_name text,
    total bigint, currency text, submitted_at timestamptz, total_count bigint
  )
  language plpgsql stable security definer
  set search_path = ''
as $$
declare
  caller uuid := app.current_user_id();
begin
  if page_size is null or page_offset is null
    or page_size not between 1 and 100 or page_offset not between 0 and 100000 then
    raise exception 'page out of range' using errcode = '22023';
  end if;
  if caller is null or app.setting_business_id() is not null then
    return;
  end if;
  return query
    select o.token, o.number, o.number_prefix, o.status, o.store_name, o.total,
      o.currency::text, o.submitted_at, count(*) over ()
    from public.orders o
    where o.buyer_user_id = caller and o.source = 'guest'
    order by o.submitted_at desc, o.id
    limit page_size offset page_offset;
end
$$;

-- Execute rights: the app role only. The API roles never reach the app schema.
do $$
declare
  api_role text;
begin
  revoke execute on function app.my_own_purchases(integer, integer) from public;
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke execute on function app.my_own_purchases(integer, integer) from %I',
        api_role);
    end if;
  end loop;
  grant execute on function app.my_own_purchases(integer, integer) to dealer_app;
  -- It reads tables with forced row-level security (as in 0017).
  if exists (
    select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid = 'app.my_own_purchases(integer, integer)'::regprocedure
      and not (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
  end if;
end
$$;

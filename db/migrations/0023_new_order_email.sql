-- 0023 New-order email (docs/specs/M6-launch.md, ticket 8; needs approval for dealer-dev)
--
-- A guest's order is saved without any member signed in, so the server cannot read the
-- seller's members to tell them. This function gives it just what that one email needs,
-- for an order that was submitted moments ago. Nothing is changed by applying it.

-- What to send for a new order, or no row when nothing should be sent: an unknown link
-- token, an order that is no longer pending or is older than ten minutes, a suspended
-- business, a business that turned the email off, or no member with an address.
create or replace function app.new_order_email(order_token text) returns table (
  order_id uuid, number bigint, number_prefix text, store_name text, store_slug text,
  customer_name text, item_count integer, total bigint, recipients text[]
)
  language sql stable security definer
  set search_path = ''
  as $$
    select o.id, o.number, o.number_prefix, o.store_name, b.slug, o.customer_name,
      (select count(*)::integer from public.order_items i
        where i.business_id = o.business_id and i.order_id = o.id),
      o.total, r.emails
    from public.orders o
    join public.businesses b on b.id = o.business_id and b.status = 'active'
    cross join lateral (
      select array_agg(m.email order by m.email) as emails from (
        -- Resend takes at most 50 addresses.
        select distinct u.email from public.memberships ms
        join public.users u on u.id = ms.user_id
        where ms.business_id = o.business_id and u.email is not null
        order by u.email limit 50
      ) m
    ) r
    where order_token ~ '^[A-Za-z0-9_-]{43}$' and o.token = order_token
      and o.status = 'pending' and o.submitted_at > now() - interval '10 minutes'
      and b.settings -> 'notifications' -> 'orderEmail' is distinct from 'false'::jsonb
      and r.emails is not null
  $$;

-- Execute rights: the app role only. The API roles never reach the app schema.
do $$
declare
  api_role text;
begin
  revoke execute on function app.new_order_email(text) from public;
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke execute on function app.new_order_email(text) from %I', api_role);
    end if;
  end loop;
  grant execute on function app.new_order_email(text) to dealer_app;
  -- It reads tables with forced row-level security (as in 0019).
  if exists (
    select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid = 'app.new_order_email(text)'::regprocedure
      and not (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
  end if;
end
$$;

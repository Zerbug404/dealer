-- 0026 Trade request email (docs/specs/M6-launch.md, ticket 12; needs approval before it is
-- applied to the live database)
--
-- The buyer who asks for trade prices is not a member of the seller, so the server cannot
-- read the seller's owners to tell them. This function gives it just what that one email
-- needs, for a request the caller sent moments ago. Nothing is changed by applying it.

-- What to send for a new request, or no row when nothing should be sent: the caller did not
-- send it or left the buyer business, it was answered or is older than ten minutes, the
-- store is closed, the owners turned the email off, or none has an address.
-- Owners only: staff cannot see or answer trade requests (docs/glossary.md).
create or replace function app.trade_request_email(store_slug text, buyer_id uuid) returns table (
  request_id uuid, requested_at timestamptz, store_name text, buyer_name text, recipients text[]
)
  language sql stable security definer
  set search_path = ''
  as $$
    select t.id, t.requested_at, seller.name, buyer.name, r.emails
    from public.trade_access t
    join public.businesses seller on seller.id = t.business_id
    join public.businesses buyer on buyer.id = t.buyer_business_id
    cross join lateral (
      select array_agg(m.email order by m.email) as emails from (
        -- The five longest-standing owners: each address counts towards the daily limits.
        select u.email from public.memberships ms
        join public.users u on u.id = ms.user_id
        where ms.business_id = t.business_id and ms.role = 'owner' and u.email is not null
        order by ms.created_at, ms.user_id limit 5
      ) m
    ) r
    where app.setting_business_id() is null
      and t.business_id = app.store_id_for_slug(store_slug)
      and t.buyer_business_id = buyer_id
      and app.is_member_of(buyer_id)
      and t.requested_by = app.current_user_id()
      and t.status = 'requested' and t.requested_at > now() - interval '10 minutes'
      and seller.settings -> 'tradeNotifications' -> 'requestEmail' is distinct from 'false'::jsonb
      and r.emails is not null
  $$;

-- Execute rights: the app role only. The API roles never reach the app schema.
do $$
declare
  api_role text;
begin
  revoke execute on function app.trade_request_email(text, uuid) from public;
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke execute on function app.trade_request_email(text, uuid) from %I', api_role);
    end if;
  end loop;
  grant execute on function app.trade_request_email(text, uuid) to dealer_app;
  -- It reads tables with forced row-level security (as in 0023).
  if exists (
    select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid = 'app.trade_request_email(text, uuid)'::regprocedure
      and not (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
  end if;
end
$$;

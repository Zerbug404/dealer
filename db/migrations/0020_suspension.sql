-- 0020 Suspension (docs/specs/M6-launch.md, ticket 1; needs approval for dealer-dev)
--
-- app.current_business_id() decides which business every workspace policy shows.
-- It now returns one only while that business is active, so a suspended business's
-- members can read and change none of its rows, whatever the app does. Nothing is
-- deleted: restoring the business brings everything back. Store reads (0009),
-- trade access (0014) and Storage uploads (0005, 0008) already require an active
-- business, and order links keep working for buyers.
--
-- `create or replace` keeps the owner and the grants from 0001.

create or replace function app.current_business_id() returns uuid
  language sql stable security definer
  set search_path = ''
  as $$
    select m.business_id
    from public.memberships m
    join public.businesses b on b.id = m.business_id
    where m.business_id = app.setting_business_id()
      and m.user_id = app.current_user_id()
      and b.status = 'active'
  $$;

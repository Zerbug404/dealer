-- M0 ticket 5: the businesses a signed-in person belongs to.
-- Used to open a business by its store address and, in ticket 6, by the business
-- switcher. Row-level security hides businesses until one is chosen, so this
-- security definer function lists only the memberships of the user in app.user_id.

create or replace function app.my_businesses()
  returns table (id uuid, slug text, name text, role text, status text)
  language sql stable security definer
  set search_path = ''
  as $$
    select b.id, b.slug, b.name, m.role, b.status
    from public.memberships m
    join public.businesses b on b.id = m.business_id
    where m.user_id = app.current_user_id()
    order by lower(b.name), b.id
  $$;

revoke execute on function app.my_businesses() from public;
grant execute on function app.my_businesses() to dealer_app;

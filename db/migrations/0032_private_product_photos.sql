-- 0032 Product photos open only while buyers may see them (decision 0041; needs approval
-- before it is applied to the live database)
--
-- The `product-images` bucket stops being public. The app serves photos at /images/... and
-- asks Storage for them as whoever is looking, so these rules decide:
--   everyone            photos of active products in open stores of active businesses
--   the seller's team   all their own photos (product_images_member_select, 0008)
--   a platform admin    photos of active products in a store that waits to be opened
-- Release the app version that serves /images/... first: the version before it links to the
-- public bucket. To undo: update storage.buckets set public = true where id = 'product-images'.

set local lock_timeout = '5s';

-- As app.may_preview_store (0030), for a person given by the caller, so that Storage, which
-- knows people by their token, uses the same rule. Internal.
create or replace function app.person_may_preview_store(
  target_business uuid, person uuid, person_session uuid
) returns boolean
  language sql stable security definer
  set search_path = ''
  as $$
    select exists (
      select 1 from public.businesses b
      where b.id = target_business and b.status = 'active' and b.store_state <> 'none'
        and (
          exists (
            select 1 from public.memberships m where m.business_id = b.id and m.user_id = person
          )
          or (b.store_state = 'waiting' and exists (
            select 1 from public.platform_admins a
            join auth.sessions s on s.user_id = a.user_id and s.factor_id = a.authenticator_id
            where a.user_id = person and s.id = person_session and s.aal::text = 'aal2'
              -- As in app.my_admin_level: no other finished authenticator on the account.
              and (
                select array_agg(f.id) from auth.mfa_factors f
                where f.user_id = a.user_id and f.status::text = 'verified'
              ) = array[a.authenticator_id]
          ))
        )
    )
  $$;

create or replace function app.may_preview_store(target_business uuid) returns boolean
  language sql stable security definer
  set search_path = ''
  as $$
    select app.person_may_preview_store(
      target_business,
      nullif(current_setting('app.preview_user_id', true), '')::uuid,
      nullif(current_setting('app.session_id', true), '')::uuid
    )
  $$;

-- The business whose store shows this photo when it is open: the photo of an active product,
-- or of a category. Null for a hidden or deleted product, a photo taken off its product, and
-- any other name. Internal.
create or replace function dealer_storage.photo_business(object_name text) returns uuid
  language sql stable security definer
  set search_path = ''
  as $$
    select case
      when object_name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f-]{36}\.webp$'
      then (
        select p.business_id from public.products p
        where p.business_id = split_part(object_name, '/', 1)::uuid
          and p.id = split_part(object_name, '/', 2)::uuid
          and p.status = 'active' and object_name = any (p.images)
      )
      when object_name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/categories/[0-9a-f-]{36}\.webp$'
      then (
        select c.business_id from public.categories c
        where c.business_id = split_part(object_name, '/', 1)::uuid and c.image_path = object_name
        limit 1
      )
    end
  $$;

-- Whether anyone may open this photo.
create or replace function dealer_storage.photo_is_public(object_name text) returns boolean
  language sql stable security definer
  set search_path = ''
  as $$
    select exists (
      select 1 from public.businesses b
      where b.id = dealer_storage.photo_business(object_name)
        and b.status = 'active' and b.store_state = 'open'
    )
  $$;

-- Whether the signed-in person may open this photo in a preview of a store that is not open.
create or replace function dealer_storage.can_preview_photo(object_name text) returns boolean
  language sql stable security definer
  set search_path = ''
  as $$
    select coalesce(app.person_may_preview_store(
      dealer_storage.photo_business(object_name),
      auth.uid(),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id')::uuid
    ), false)
  $$;

-- The photos of a business, for a platform admin's action that closes its store: their
-- resized copies are cleared.
create or replace function app.admin_business_photos(target_business uuid)
  returns table (path text)
  language plpgsql stable security definer
  set search_path = ''
  as $$
  begin
    perform app.require_platform_admin();
    return query
      select unnest(p.images) from public.products p where p.business_id = target_business
      union all
      select c.image_path from public.categories c
        where c.business_id = target_business and c.image_path is not null;
  end
  $$;

do $$
declare
  fn text;
  other_role text;
  internal constant text[] := array[
    'app.person_may_preview_store(uuid, uuid, uuid)', 'dealer_storage.photo_business(text)'
  ];
  callable constant text[] := array[
    'app.admin_business_photos(uuid)', 'dealer_storage.photo_is_public(text)',
    'dealer_storage.can_preview_photo(text)'
  ];
begin
  foreach fn in array internal || callable loop
    execute format('revoke execute on function %s from public', fn);
    foreach other_role in array array['anon', 'authenticated', 'service_role'] loop
      if exists (select 1 from pg_roles where rolname = other_role) then
        execute format('revoke execute on function %s from %I', fn, other_role);
      end if;
    end loop;
  end loop;
  grant execute on function app.admin_business_photos(uuid) to dealer_app;

  if exists (select 1 from pg_roles where rolname = 'anon') then
    grant usage on schema dealer_storage to anon;
    grant execute on function dealer_storage.photo_is_public(text) to anon;
    grant execute on function dealer_storage.can_preview_photo(text) to authenticated;
  end if;

  if exists (select 1 from pg_namespace where nspname = 'storage') then
    -- Only opening one photo by its exact name. Without this, the same rule would let anyone
    -- list every store's photos.
    create policy product_images_public_select on storage.objects
      for select to anon
      using (
        bucket_id = 'product-images'
        and current_setting('storage.operation', true)
          in ('storage.object.get_authenticated', 'object.get_authenticated')
        and dealer_storage.photo_is_public(name)
      );
    create policy product_images_preview_select on storage.objects
      for select to authenticated
      using (
        bucket_id = 'product-images'
        and current_setting('storage.operation', true)
          in ('storage.object.get_authenticated', 'object.get_authenticated')
        and dealer_storage.can_preview_photo(name)
      );
    update storage.buckets set public = false where id = 'product-images';
  end if;

  -- They read tables with forced row-level security (as in 0001 and 0014).
  if exists (
    select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid = any ((internal || callable)::regprocedure[]) and not (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
  end if;
end
$$;

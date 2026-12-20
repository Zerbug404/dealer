-- M0 ticket 7, part 2: business logos, and two fixes from earlier reviews.

-- 1. Only owners change business details (docs/glossary.md). Until now the update
--    policy allowed any member of the current business; withBusiness also checks
--    the role, and this makes the database refuse staff on its own.
drop policy businesses_current_update on businesses;
create policy businesses_current_update on businesses
  for update to dealer_app
  using (
    id = (select app.current_business_id())
    and exists (
      select 1 from memberships m
      where m.business_id = businesses.id
        and m.user_id = (select app.current_user_id())
        and m.role = 'owner'
    )
  )
  with check (id = (select app.current_business_id()));

-- 2. Fixed search_path on the remaining helper functions (Supabase advisor 0011).
alter function app.setting_business_id() set search_path = '';
alter function app.current_user_id() set search_path = '';
alter function app.touch_updated_at() set search_path = '';

-- 3. Logos. Files live in the public `logos` bucket at {business_id}/{random}.{ext}.
--    Anyone can view a logo (it is shown on the storefront). Only an owner of an
--    active business can add or remove files in that business's folder; uploads
--    go through the signed-in person's Supabase session, never the service role.
--
--    The check runs as the Supabase `authenticated` role, which cannot read our
--    tables, so it is a security definer function in its own schema. That schema
--    is not exposed by the Supabase data API.
create schema if not exists dealer_storage;
revoke all on schema dealer_storage from public;

create or replace function dealer_storage.can_manage_logos(folder text) returns boolean
  language sql stable security definer
  set search_path = ''
  as $$
    select case
      when folder ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then exists (
        select 1
        from public.memberships m
        join public.businesses b on b.id = m.business_id
        where m.business_id = folder::uuid
          and m.user_id = auth.uid()
          and m.role = 'owner'
          and b.status = 'active'
      )
      else false
    end
  $$;

revoke execute on function dealer_storage.can_manage_logos(text) from public;

-- Like app.current_business_id(), it reads tables with forced RLS, so it must be
-- owned by a role that RLS does not restrict. Stop here instead of failing quietly.
do $$
begin
  if not exists (
    select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid = 'dealer_storage.can_manage_logos(text)'::regprocedure
      and (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
  end if;
end
$$;

-- Only file names the app creates: {business_id}/{uuid}.{png|jpg|webp}.
alter table businesses add constraint businesses_logo_path_check check (
  logo_path is null
  or logo_path ~ ('^' || id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$')
);

-- Bucket and policies exist only on Supabase (the local test database has no storage schema).
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant usage on schema dealer_storage to authenticated;
    grant execute on function dealer_storage.can_manage_logos(text) to authenticated;
  end if;

  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('logos', 'logos', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
    on conflict (id) do update
      set public = excluded.public,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;

    create policy logos_owner_select on storage.objects
      for select to authenticated
      using (bucket_id = 'logos' and dealer_storage.can_manage_logos((storage.foldername(name))[1]));
    -- Uploads may bypass the app and call Storage directly with the person's own
    -- token, so the policy itself allows only our file names, one folder level deep,
    -- and at most 3 files per business (the current logo, its replacement and a spare).
    create policy logos_owner_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'logos'
        and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$'
        and dealer_storage.can_manage_logos((storage.foldername(name))[1])
        and (
          select count(*) from storage.objects other
          where other.bucket_id = 'logos'
            and (storage.foldername(other.name))[1] = (storage.foldername(objects.name))[1]
        ) < 3
      );
    create policy logos_owner_delete on storage.objects
      for delete to authenticated
      using (bucket_id = 'logos' and dealer_storage.can_manage_logos((storage.foldername(name))[1]));
  end if;
end
$$;

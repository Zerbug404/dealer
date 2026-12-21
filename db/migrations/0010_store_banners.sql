-- M2 ticket 7: store banner slides.
--
-- Files live in the public `store-banners` bucket at {business_id}/{uuid}.webp.
-- Anyone can view a banner (it is shown on the storefront). Only an owner of an
-- active business can add or remove files in that business's folder, through the
-- signed-in person's Supabase session (never the service role), like logos
-- (migration 0005). The server converts every upload to WebP with sharp, at most
-- 2,400 px wide, before it reaches storage.
--
-- Which banners show, their order and alt text are kept in
-- businesses.settings.storefront.banners (validated in src/modules/accounts/settings.ts),
-- so no table changes are needed.

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('store-banners', 'store-banners', true, 2097152, array['image/webp'])
    on conflict (id) do update
      set public = excluded.public,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;

    create policy store_banners_owner_select on storage.objects
      for select to authenticated
      using (
        bucket_id = 'store-banners'
        and dealer_storage.can_manage_logos((storage.foldername(name))[1])
      );
    -- Uploads may bypass the app and call Storage directly with the person's own
    -- token, so the policy itself allows only our file names, one folder level deep,
    -- and at most 6 files per business (3 slides, their replacements in flight).
    create policy store_banners_owner_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'store-banners'
        and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'
        and dealer_storage.can_manage_logos((storage.foldername(name))[1])
        and (
          select count(*) from storage.objects other
          where other.bucket_id = 'store-banners'
            and (storage.foldername(other.name))[1] = (storage.foldername(objects.name))[1]
        ) < 6
      );
    create policy store_banners_owner_delete on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'store-banners'
        and dealer_storage.can_manage_logos((storage.foldername(name))[1])
      );
  end if;
end
$$;

-- Room in the store-banners bucket for 6 banners, each with an optional
-- separate phone image (founder's banner requirements, 2026-12-21).
--
-- Migration 0010 allowed at most 6 files per business folder: 3 slides and their
-- replacements in flight. With up to 6 slides and 6 phone images, a business needs
-- 12 files, plus room for 2 uploads in flight or leftovers that the app clears
-- after 10 minutes. Only the file count changes; names, owner-only writes, the
-- 2 MB size limit and the WebP type stay as they were.

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    drop policy if exists store_banners_owner_insert on storage.objects;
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
        ) < 14
      );
  end if;
end
$$;

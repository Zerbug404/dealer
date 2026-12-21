-- 0008 Product images (docs/specs/M1-products.md, ticket 4; needs approval for dealer-dev)
--
-- A public `product-images` bucket. Files are WebP, resized in the browser (or by
-- the image-link fetcher) before upload, at
--   {business_id}/{product_id}/{uuid}.webp      product images
--   {business_id}/categories/{uuid}.webp        category images
-- Owners and staff of an active business may add and remove them; the product
-- must belong to that business. Paths stored on products and categories are
-- already constrained to the same folders by 0007.

create or replace function dealer_storage.can_manage_product_images(business_folder text, item_folder text)
  returns boolean
  language sql stable security definer
  set search_path = ''
  as $$
    select case
      when business_folder ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and (
          item_folder = 'categories'
          or item_folder ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        )
      then exists (
        select 1
        from public.memberships m
        join public.businesses b on b.id = m.business_id
        where m.business_id = business_folder::uuid
          and m.user_id = auth.uid()
          and b.status = 'active'
      )
      and (
        item_folder = 'categories'
        or exists (
          select 1 from public.products p
          where p.business_id = business_folder::uuid and p.id = item_folder::uuid
        )
      )
      else false
    end
  $$;

revoke execute on function dealer_storage.can_manage_product_images(text, text) from public;

do $$
begin
  if not exists (
    select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid = 'dealer_storage.can_manage_product_images(text, text)'::regprocedure
      and (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
  end if;
end
$$;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function dealer_storage.can_manage_product_images(text, text) to authenticated;
  end if;

  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('product-images', 'product-images', true, 2097152, array['image/webp'])
    on conflict (id) do update
      set public = excluded.public,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;

    create policy product_images_member_select on storage.objects
      for select to authenticated
      using (
        bucket_id = 'product-images'
        and dealer_storage.can_manage_product_images(
          (storage.foldername(name))[1], (storage.foldername(name))[2])
      );
    -- Uploads may bypass the app and call Storage directly with the person's own
    -- token, so the policy allows only our file names, two folder levels deep, and
    -- at most 12 files per product (8 images plus room to replace them) and 250
    -- category images per business (200 categories plus room to replace them).
    create policy product_images_member_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'product-images'
        and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|categories)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'
        and dealer_storage.can_manage_product_images(
          (storage.foldername(name))[1], (storage.foldername(name))[2])
        and (
          select count(*) from storage.objects other
          where other.bucket_id = 'product-images'
            and (storage.foldername(other.name))[1] = (storage.foldername(objects.name))[1]
            and (storage.foldername(other.name))[2] = (storage.foldername(objects.name))[2]
        ) < case when (storage.foldername(name))[2] = 'categories' then 250 else 12 end
      );
    create policy product_images_member_delete on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'product-images'
        and dealer_storage.can_manage_product_images(
          (storage.foldername(name))[1], (storage.foldername(name))[2])
      );
  end if;
end
$$;

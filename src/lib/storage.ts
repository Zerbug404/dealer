/** Public address of a logo in the Supabase `logos` bucket, or null when there is none. */
export function logoUrl(path: string | null | undefined): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!path || !base) return null;
  return `${base.replace(/\/$/, "")}/storage/v1/object/public/logos/${path}`;
}

/** Public address of a product image in the Supabase `product-images` bucket. */
export function productImageUrl(path: string | null | undefined): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!path || !base) return null;
  return `${base.replace(/\/$/, "")}/storage/v1/object/public/product-images/${path}`;
}

/** Public address of a store banner in the Supabase `store-banners` bucket. */
export function bannerUrl(path: string | null | undefined): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!path || !base) return null;
  return `${base.replace(/\/$/, "")}/storage/v1/object/public/store-banners/${path}`;
}

import { isDemoFile } from "./demo";

/** Public address of a logo in the Supabase `logos` bucket, or null when there is none. */
export function logoUrl(path: string | null | undefined): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (path && isDemoFile(path)) return `/${path}`;
  if (!path || !base) return null;
  return `${base.replace(/\/$/, "")}/storage/v1/object/public/logos/${path}`;
}

/**
 * The address where buyers see a product or category photo, on DEALER itself: it opens only
 * while the product and its store are open (decision 0041). Pages show it with ProductPhoto.
 */
export function productImageUrl(path: string): string {
  return isDemoFile(path) ? `/${path}` : `/images/${path}`;
}

/** Public address of a store banner in the Supabase `store-banners` bucket. */
export function bannerUrl(path: string | null | undefined): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (path && isDemoFile(path)) return `/${path}`;
  if (!path || !base) return null;
  return `${base.replace(/\/$/, "")}/storage/v1/object/public/store-banners/${path}`;
}

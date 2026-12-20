/** Public address of a logo in the Supabase `logos` bucket, or null when there is none. */
export function logoUrl(path: string | null | undefined): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!path || !base) return null;
  return `${base.replace(/\/$/, "")}/storage/v1/object/public/logos/${path}`;
}

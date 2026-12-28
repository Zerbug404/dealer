// Addresses of product and category photos (decision 0041). Client-safe.
//   /images/{path}      what buyers see: opens only while the product and store are open
//   /images/own/{path}  what the seller's team sees, and previews: checked for the person

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const photoPath = new RegExp(`^${uuid}/(?:${uuid}|categories)/${uuid}\\.webp$`);

/** Whether this is a photo file name we create in the `product-images` bucket. */
export function isPhotoPath(path: string): boolean {
  return photoPath.test(path);
}

/** The widths a person's own photos come in: those Next.js asks for, up to the stored size. */
export const ownPhotoWidths = [32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1600];

/** The address of the photo at the first of those widths that is large enough. */
export function ownPhotoUrl(path: string, width: number): string {
  const fit = ownPhotoWidths.find((step) => step >= width) ?? ownPhotoWidths.at(-1)!;
  return `/images/own/${path}?w=${fit}`;
}

/**
 * The photo's path when a link leads to one of ours: at `origin`, or at the public Storage
 * address that product exports held before decision 0041. Otherwise null.
 */
export function photoPathOf(link: string, origin: string): string | null {
  const storage = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  for (const start of [
    `${origin}/images/`,
    ...(storage ? [`${storage}/storage/v1/object/public/product-images/`] : []),
  ]) {
    if (link.startsWith(start) && isPhotoPath(link.slice(start.length))) {
      return link.slice(start.length);
    }
  }
  return null;
}

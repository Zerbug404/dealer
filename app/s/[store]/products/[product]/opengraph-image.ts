import { linkPreviewSize, toLinkPreviewJpeg } from "@/lib/images";
import { readPublicPhoto } from "@/lib/photo-files";
import { storeIsOpen } from "@/lib/tenancy";
import { loadStoreProduct } from "@/modules/storefront/queries";

// The link preview image for a product: its cover photo as a JPEG. A product
// without photos, or one that is not available, has no preview image.

export const size = linkPreviewSize;
export const contentType = "image/jpeg";
export const alt = "Product photo";

export default async function Image({
  params,
}: {
  params: Promise<{ store: string; product: string }>;
}) {
  const { store, product: id } = await params;
  // Anyone may keep this picture, so a store that is not open has none, even in a preview.
  if (!(await storeIsOpen(store))) return new Response(null, { status: 404 });
  const product = await loadStoreProduct(store, id);
  const path = product?.images[0];
  if (!path) return new Response(null, { status: 404 });
  try {
    // Storage holds photos of at most 2 MB.
    const bytes = await readPublicPhoto(path);
    if (!bytes) return new Response(null, { status: 404 });
    const jpeg = await toLinkPreviewJpeg(bytes);
    return new Response(new Uint8Array(jpeg), {
      headers: { "Content-Type": contentType, "Cache-Control": "public, max-age=3600" },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

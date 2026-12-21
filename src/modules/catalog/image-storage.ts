import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { NotFoundError } from "@/lib/tenancy";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { addProductImage, getProductImages, TooManyImagesError } from "./images";
import { maxImageBytes, maxImagesPerProduct } from "./rules";

// Shared steps of the product image actions (uploads and image links): find the
// business and product, check the limit, store a converted WebP and record it.
// Server only; the actions in image-actions.ts and image-link-actions.ts call these.

export type ImagesResult = { ok: true; images: string[] } | { ok: false; error: string };
export type ImageTarget = NonNullable<Awaited<ReturnType<typeof imageTarget>>>;

const bucket = "product-images";
const slugInput = z.string().min(1).max(60);
export const productNotFound = {
  ok: false as const,
  error: "This product was not found. Reload the page.",
};

export function logImageFailure(where: string, error: unknown) {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  console.error(where, {
    name: error instanceof Error ? error.name : typeof error,
    code: (cause as { code?: string } | undefined)?.code,
  });
}

/** The active business behind a store address and the product id, if both are valid. */
export async function imageTarget(slug: unknown, productId: unknown) {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/products`);
  const parsedSlug = slugInput.safeParse(slug);
  const id = z.uuid().safeParse(productId);
  if (!parsedSlug.success || !id.success) return null;
  const business = (await listMyBusinesses(user.id)).find(
    (item) => item.slug === parsedSlug.data && item.status === "active",
  );
  return business ? { user, business, productId: id.data.toLowerCase() } : null;
}

/** Null when the product has room for another image, otherwise the result to return. */
export async function checkImageRoom(found: ImageTarget): Promise<ImagesResult | null> {
  try {
    const current = await getProductImages(found.business.id, found.user.id, found.productId);
    if (current.length < maxImagesPerProduct) return null;
    return { ok: false, error: `A product can have up to ${maxImagesPerProduct} images.` };
  } catch (error) {
    if (error instanceof NotFoundError) return productNotFound;
    logImageFailure("getProductImages failed", error);
    return { ok: false, error: "The image was not added. Try again." };
  }
}

export async function removeImageFile(path: string) {
  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.storage.from(bucket).remove([path]);
    if (error) throw error;
  } catch (error) {
    logImageFailure("removing a product image failed", error);
  }
}

/** Stores a converted WebP at the end of the product's images. */
export async function storeProductImage(found: ImageTarget, webp: Buffer): Promise<ImagesResult> {
  if (webp.length > maxImageBytes) {
    return { ok: false, error: "This image is too large. Try another." };
  }
  const path = `${found.business.id}/${found.productId}/${randomUUID()}.webp`;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.storage.from(bucket).upload(path, webp, {
    contentType: "image/webp",
    // One day, so a removed photo stops being served soon after.
    cacheControl: "86400",
    upsert: false,
  });
  if (error) {
    logImageFailure("product image upload failed", error);
    return { ok: false, error: "The image was not uploaded. Try again." };
  }
  try {
    const images = await addProductImage(found.business.id, found.user.id, found.productId, path);
    return { ok: true, images };
  } catch (failure) {
    await removeImageFile(path);
    if (failure instanceof TooManyImagesError) return { ok: false, error: failure.message };
    if (failure instanceof NotFoundError) return productNotFound;
    logImageFailure("addProductImage failed", failure);
    return { ok: false, error: "The image was not added. Try again." };
  }
}

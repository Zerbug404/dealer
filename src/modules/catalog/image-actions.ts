"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { toProductWebp, UnreadableImageError } from "@/lib/images";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { NotFoundError } from "@/lib/tenancy";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import {
  addProductImage,
  getProductImages,
  isProductImagePath,
  removeProductImage,
  setProductCover,
  TooManyImagesError,
} from "./images";
import { maxImageBytes, maxImagesPerProduct } from "./rules";

// Product image actions for owners and staff (M1 ticket 4).

export type ImagesResult = { ok: true; images: string[] } | { ok: false; error: string };

const bucket = "product-images";
const slugInput = z.string().min(1).max(60);
const notFound = { ok: false as const, error: "This product was not found. Reload the page." };

function logFailure(where: string, error: unknown) {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  console.error(where, {
    name: error instanceof Error ? error.name : typeof error,
    code: (cause as { code?: string } | undefined)?.code,
  });
}

/** The active business behind a store address and the product id, if both are valid. */
async function target(slug: unknown, productId: unknown) {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/products`);
  const parsedSlug = slugInput.safeParse(slug);
  const id = z.uuid().safeParse(productId);
  if (!parsedSlug.success || !id.success) return null;
  const business = (await listMyBusinesses(user.id)).find(
    (item) => item.slug === parsedSlug.data && item.status === "active",
  );
  return business ? { user, business, productId: id.data.toLowerCase() } : null;
}

async function removeFile(path: string) {
  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.storage.from(bucket).remove([path]);
    if (error) throw error;
  } catch (error) {
    logFailure("removing a product image failed", error);
  }
}

/**
 * Adds one image at the end of the product's images. The browser resizes photos
 * first; the server converts every upload (JPEG, PNG or WebP) to a clean WebP.
 */
export async function uploadProductImageAction(
  slug: string,
  productId: string,
  formData: FormData,
): Promise<ImagesResult> {
  const found = await target(slug, productId);
  if (!found) return notFound;
  const file = formData.get("image");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose an image." };
  if (file.size > maxImageBytes) return { ok: false, error: "The image must be 2 MB or smaller." };

  const { user, business } = found;
  try {
    const current = await getProductImages(business.id, user.id, found.productId);
    if (current.length >= maxImagesPerProduct) {
      return { ok: false, error: `A product can have up to ${maxImagesPerProduct} images.` };
    }
  } catch (error) {
    if (error instanceof NotFoundError) return notFound;
    logFailure("getProductImages failed", error);
    return { ok: false, error: "The image was not added. Try again." };
  }

  let bytes: Buffer;
  try {
    bytes = await toProductWebp(new Uint8Array(await file.arrayBuffer()));
  } catch (error) {
    if (!(error instanceof UnreadableImageError)) logFailure("image conversion failed", error);
    return { ok: false, error: "This image could not be read. Use a PNG, JPG or WebP photo." };
  }
  if (bytes.length > maxImageBytes) {
    return { ok: false, error: "This image is too large. Try another." };
  }

  const path = `${business.id}/${found.productId}/${randomUUID()}.webp`;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.storage.from(bucket).upload(path, bytes, {
    contentType: "image/webp",
    // One day, so a removed photo stops being served soon after.
    cacheControl: "86400",
    upsert: false,
  });
  if (error) {
    logFailure("product image upload failed", error);
    return { ok: false, error: "The image was not uploaded. Try again." };
  }
  try {
    const images = await addProductImage(business.id, user.id, found.productId, path);
    revalidatePath(`/w/${business.slug}/products`);
    return { ok: true, images };
  } catch (failure) {
    await removeFile(path);
    if (failure instanceof TooManyImagesError) return { ok: false, error: failure.message };
    if (failure instanceof NotFoundError) return notFound;
    logFailure("addProductImage failed", failure);
    return { ok: false, error: "The image was not added. Try again." };
  }
}

/** Removes one image from the product and deletes its file. */
export async function removeProductImageAction(
  slug: string,
  productId: string,
  path: string,
): Promise<ImagesResult> {
  const found = await target(slug, productId);
  if (!found || typeof path !== "string") return notFound;
  if (!isProductImagePath(found.business.id, found.productId, path)) return notFound;
  try {
    const images = await removeProductImage(
      found.business.id,
      found.user.id,
      found.productId,
      path,
    );
    await removeFile(path);
    revalidatePath(`/w/${found.business.slug}/products`);
    return { ok: true, images };
  } catch (error) {
    if (error instanceof NotFoundError) return notFound;
    logFailure("removeProductImage failed", error);
    return { ok: false, error: "The image was not removed. Try again." };
  }
}

/** Makes one of the product's images its cover (the first image). */
export async function setProductCoverAction(
  slug: string,
  productId: string,
  path: string,
): Promise<ImagesResult> {
  const found = await target(slug, productId);
  if (!found || typeof path !== "string") return notFound;
  if (!isProductImagePath(found.business.id, found.productId, path)) return notFound;
  try {
    const images = await setProductCover(found.business.id, found.user.id, found.productId, path);
    revalidatePath(`/w/${found.business.slug}/products`);
    return { ok: true, images };
  } catch (error) {
    if (error instanceof NotFoundError) return notFound;
    logFailure("setProductCover failed", error);
    return { ok: false, error: "The cover was not changed. Try again." };
  }
}

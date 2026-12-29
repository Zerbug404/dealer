"use server";

import { revalidatePath } from "next/cache";
import { demoKind, demoNoFiles, isDemoFile } from "@/lib/demo";
import { toProductWebp, UnreadableImageError } from "@/lib/images";
import { logFailure } from "@/lib/log-failure";
import { NotFoundError } from "@/lib/tenancy";
import {
  checkImageRoom,
  imageTarget as target,
  type ImagesResult,
  productNotFound as notFound,
  removeImageFile as removeFile,
  storeProductImage,
} from "./image-storage";
import { isProductImagePath, removeProductImage, setProductCover } from "./images";
import { maxImageBytes } from "./rules";

// Product image actions for owners and staff (M1 ticket 4).

export type { ImagesResult } from "./image-storage";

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
  if (demoKind(found.business.slug)) return { ok: false, error: demoNoFiles };
  const file = formData.get("image");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose an image." };
  if (file.size > maxImageBytes) return { ok: false, error: "The image must be 2 MB or smaller." };
  const full = await checkImageRoom(found);
  if (full) return full;

  let bytes: Buffer;
  try {
    bytes = await toProductWebp(new Uint8Array(await file.arrayBuffer()));
  } catch (error) {
    if (!(error instanceof UnreadableImageError)) logFailure("image conversion failed", error);
    return { ok: false, error: "This image could not be read. Use a PNG, JPG or WebP photo." };
  }
  const result = await storeProductImage(found, bytes);
  if (result.ok) revalidatePath(`/w/${found.business.slug}/products`);
  return result;
}

/** Removes one image from the product and deletes its file. */
export async function removeProductImageAction(
  slug: string,
  productId: string,
  path: string,
): Promise<ImagesResult> {
  const found = await target(slug, productId);
  if (!found || typeof path !== "string") return notFound;
  if (!isDemoFile(path) && !isProductImagePath(found.business.id, found.productId, path)) {
    return notFound;
  }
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
  if (!isDemoFile(path) && !isProductImagePath(found.business.id, found.productId, path)) {
    return notFound;
  }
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

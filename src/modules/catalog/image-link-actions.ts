"use server";

import { revalidatePath } from "next/cache";
import { toProductWebp, UnreadableImageError } from "@/lib/images";
import { fetchRemoteImage, isFetchableUrl, RemoteImageError } from "@/lib/remote-image";
import {
  checkImageRoom,
  imageTarget,
  type ImagesResult,
  logImageFailure,
  productNotFound,
  storeProductImage,
} from "./image-storage";
import { isAllowedImageUrl } from "./import-rules";

// Image links from an import file (M1 ticket 8). After an import saves, the
// browser sends each product's links here one at a time and shows progress.
// The server downloads the link with the guards in src/lib/remote-image.ts,
// converts it with sharp and stores it like an upload. Owners and staff.

function usableLink(link: unknown): string | null {
  if (typeof link !== "string" || link.length > 2048 || !URL.canParse(link)) return null;
  const url = new URL(link);
  return isAllowedImageUrl(url) && isFetchableUrl(url) ? url.href : null;
}

/** Downloads one image link and adds it at the end of the product's images. */
export async function addProductImageFromLinkAction(
  slug: string,
  productId: string,
  link: string,
): Promise<ImagesResult> {
  const found = await imageTarget(slug, productId);
  if (!found) return productNotFound;
  const href = usableLink(link);
  if (!href) return { ok: false, error: "Image links must be full https:// web addresses." };
  const full = await checkImageRoom(found);
  if (full) return full;

  let webp: Buffer;
  try {
    webp = await toProductWebp(new Uint8Array(await fetchRemoteImage(href)), "link");
  } catch (error) {
    if (error instanceof RemoteImageError) return { ok: false, error: error.message };
    if (error instanceof UnreadableImageError) {
      return { ok: false, error: "This link is not a PNG, JPG, WebP or GIF image." };
    }
    logImageFailure("image link failed", error);
    return { ok: false, error: "The image could not be added. Try again." };
  }
  const result = await storeProductImage(found, webp);
  if (result.ok) revalidatePath(`/w/${found.business.slug}/products`);
  return result;
}

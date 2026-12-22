"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { toProductWebp, UnreadableImageError } from "@/lib/images";
import { logFailure } from "@/lib/log-failure";
import { hitRateLimit, rateLimitKey, rateLimits } from "@/lib/rate-limit";
import { fetchRemoteImage, isFetchableUrl, RemoteImageError } from "@/lib/remote-image";
import {
  checkImageRoom,
  imageTarget,
  type ImagesResult,
  productNotFound,
  storeProductImage,
} from "./image-storage";
import { isAllowedImageUrl } from "./import-rules";

// Image links from an import file (M1 ticket 8). After an import saves, the
// browser sends each product's links here one at a time and shows progress.
// The server downloads the link with the guards in src/lib/remote-image.ts,
// converts it with sharp and stores it like an upload. Owners and staff.

const linkInput = z.url({ protocol: /^https$/ }).max(2048);

function usableLink(link: unknown): string | null {
  const parsed = linkInput.safeParse(link);
  if (!parsed.success) return null;
  const url = new URL(parsed.data);
  return isAllowedImageUrl(url) && isFetchableUrl(url) ? url.href : null;
}

// Each download can hold 10 MB and a decode of up to 4,096 x 4,096 pixels, so this
// server instance runs at most 2 at once, and 1 per business. All instances together
// share a limit per business (decision 0010).
const maxRunning = 2;
const running = new Set<string>();
let runningCount = 0;

async function withDownloadSlot<T>(businessId: string, fn: () => Promise<T>): Promise<T | null> {
  if (runningCount >= maxRunning || running.has(businessId)) return null;
  runningCount += 1;
  running.add(businessId);
  try {
    return await fn();
  } finally {
    runningCount -= 1;
    running.delete(businessId);
  }
}

class TooManyLinksError extends Error {}

const busyMessage = "Another image is downloading. Try again in a moment.";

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

  let webp: Buffer | null;
  try {
    webp = await withDownloadSlot(found.business.id, async () => {
      const limit = rateLimitKey("image-link", "business", found.business.id);
      if (!(await hitRateLimit(limit, rateLimits.imageLinks))) throw new TooManyLinksError();
      return toProductWebp(new Uint8Array(await fetchRemoteImage(href)), "link");
    });
  } catch (error) {
    if (error instanceof TooManyLinksError) {
      return { ok: false, error: "Too many images at once. Try again in a minute." };
    }
    if (error instanceof RemoteImageError) return { ok: false, error: error.message };
    if (error instanceof UnreadableImageError) {
      return { ok: false, error: "This link is not a PNG, JPG, WebP or GIF image." };
    }
    logFailure("image link failed", error);
    return { ok: false, error: "The image could not be added. Try again." };
  }
  if (!webp) return { ok: false, error: busyMessage };
  const result = await storeProductImage(found, webp);
  if (result.ok) revalidatePath(`/w/${found.business.slug}/products`);
  return result;
}

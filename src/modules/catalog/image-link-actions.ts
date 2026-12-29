"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { demoKind, demoNoFiles } from "@/lib/demo";
import { TooManyPixelsError, toProductWebp, UnreadableImageError } from "@/lib/images";
import { logFailure } from "@/lib/log-failure";
import { hitRateLimit, rateLimitKey, rateLimits } from "@/lib/rate-limit";
import { readPublicPhoto } from "@/lib/photo-files";
import { photoPathOf } from "@/lib/photo-path";
import { siteOrigin } from "@/lib/site-origin";
import { fetchRemoteImage, isFetchableUrl, RemoteImageError } from "@/lib/remote-image";
import { imageBusiness, productNotFound, storeProductImage, tooManyImages } from "./image-storage";
import { countProductImages } from "./images";
import { isAllowedImageUrl } from "./import-rules";
import {
  type LinkedPhoto,
  linksPerCall,
  type PhotoResult,
  type PhotosResult,
} from "./linked-photos";
import { maxImagesPerProduct } from "./rules";

// Image links from an import file (M1 ticket 8). After an import saves, the browser sends
// the links here a few at a time and shows progress. Next.js runs one action of a page at
// a time, so only the links of one call can download together. The server downloads each
// link with the guards in src/lib/remote-image.ts, converts it with sharp and stores it
// like an upload. Owners and staff.

const linkInput = z.url({ protocol: /^https$/ }).max(2048);
const photosInput = z
  .array(z.object({ productId: z.string().max(100), link: z.string().max(10_000) }))
  .min(1)
  .max(linksPerCall);

function usableLink(link: string): string | null {
  const parsed = linkInput.safeParse(link);
  if (!parsed.success) return null;
  const url = new URL(parsed.data);
  return isAllowedImageUrl(url) && isFetchableUrl(url) ? url.href : null;
}

// Each download can hold 10 MB, and twice that for a moment as it is put together, so a call
// holds at most 12 at once, from the start of a download until its picture is converted. This
// server instance answers at most 2 calls at once, and 1 per business. All instances together
// share a limit per business (decision 0010).
const downloadsAtOnce = 12;
const maxCalls = 2;
// Vercel stops a call at 5 minutes. A call starts no download after 90 seconds and no
// conversion after 200, however slow the sites or the other call's pictures are, so it can
// still answer for every link.
const downloadWithinMs = 90_000;
const convertWithinMs = 200_000;
const running = new Set<string>();

// A conversion can take 300 MB, so conversions wait for each other across calls, whatever has
// downloaded.
let lastConversion: Promise<unknown> = Promise.resolve();

/** Null when its turn comes too late in the call. */
function convert(bytes: Uint8Array, startBy: number): Promise<Buffer | null> {
  const conversion = lastConversion.then(() =>
    Date.now() > startBy ? null : toProductWebp(bytes, "link"),
  );
  lastConversion = conversion.catch(() => undefined);
  return conversion;
}

type Converted = { ok: true; webp: Buffer } | { ok: false; error: string };

const couldNotAdd = { ok: false as const, error: "The image could not be added. Try again." };

/** Never rejects: what went wrong with a link is its result. */
async function download(href: string, origin: string, callStarted: number): Promise<Converted> {
  if (Date.now() > callStarted + downloadWithinMs) return couldNotAdd;
  try {
    // A link from a product export: read from our own storage, if anyone may see the photo.
    const own = photoPathOf(href, origin);
    const bytes = own ? await readPublicPhoto(own) : await fetchRemoteImage(href);
    if (!bytes) return { ok: false, error: "No image was found at this link." };
    const webp = await convert(bytes, callStarted + convertWithinMs);
    return webp ? { ok: true, webp } : couldNotAdd;
  } catch (error) {
    if (error instanceof RemoteImageError) return { ok: false, error: error.message };
    if (error instanceof TooManyPixelsError) {
      return { ok: false, error: "This photo is larger than 25 megapixels. Use a smaller one." };
    }
    if (error instanceof UnreadableImageError) {
      return { ok: false, error: "This link is not a PNG, JPG, WebP or GIF image." };
    }
    logFailure("image link failed", error);
    return couldNotAdd;
  }
}

/** Runs at most `max` of the tasks given to it at once, the others in order after them. */
function inTurn(max: number) {
  let free = max;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (free > 0) free -= 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else free += 1;
    }
  };
}

type Found = NonNullable<Awaited<ReturnType<typeof imageBusiness>>>;

async function addPhotos(found: Found, photos: LinkedPhoto[]): Promise<PhotoResult[]> {
  const counts = await countProductImages(
    found.business.id,
    found.user.id,
    photos.map((photo) => photo.productId),
  );
  // The photos of one product are stored one after another, in the order of the file (the
  // first is the cover); different products do not wait for each other.
  const stored = new Map<string, Promise<unknown>>();
  const slot = inTurn(downloadsAtOnce);
  const callStarted = Date.now();
  const origin = await siteOrigin();
  return Promise.all(
    photos.map(async ({ productId, link }): Promise<PhotoResult> => {
      const count = counts.get(productId);
      if (count === undefined) return productNotFound;
      const href = usableLink(link);
      if (!href) return { ok: false, error: "Image links must be full https:// web addresses." };
      if (count >= maxImagesPerProduct) return tooManyImages;
      counts.set(productId, count + 1);
      const downloading = slot(() => download(href, origin, callStarted));
      const before = stored.get(productId);
      const storing = (async (): Promise<PhotoResult> => {
        const [image] = await Promise.all([downloading, before]);
        if (!image.ok) return image;
        try {
          const result = await storeProductImage({ ...found, productId }, image.webp);
          return result.ok ? { ok: true } : result;
        } catch (error) {
          // Answered here, so the call ends only when every link has.
          logFailure("storing a linked image failed", error);
          return { ok: false, error: "The image was not added. Try again." };
        }
      })();
      stored.set(productId, storing);
      return storing;
    }),
  );
}

/** Downloads up to 24 image links and adds each at the end of its product's images. */
export async function addPhotosFromLinksAction(
  slug: string,
  photos: LinkedPhoto[],
): Promise<PhotosResult> {
  const found = await imageBusiness(slug);
  if (!found) return { ok: false, error: "This business was not found. Reload the page." };
  // A demo fetches nothing from other sites.
  if (demoKind(found.business.slug)) return { ok: false, error: demoNoFiles };
  const parsed = photosInput.safeParse(photos);
  if (!parsed.success) return { ok: false, error: "The photos were not added. Try again." };
  const businessId = found.business.id;
  if (running.size >= maxCalls || running.has(businessId)) {
    return { ok: false, busy: true, error: "Other photos are downloading. Try again in a moment." };
  }
  running.add(businessId);
  try {
    // Per person too, so having several businesses does not allow more.
    for (const limit of [
      rateLimitKey("image-link", "business", businessId),
      rateLimitKey("image-link", "user", found.user.id),
    ]) {
      if (!(await hitRateLimit(limit, rateLimits.imageLinks, parsed.data.length))) {
        return { ok: false, busy: true, error: "Too many photos at once. Try again in a minute." };
      }
    }
    const results = await addPhotos(found, parsed.data);
    if (results.some((result) => result.ok)) revalidatePath(`/w/${found.business.slug}/products`);
    return { ok: true, results };
  } catch (error) {
    logFailure("addPhotosFromLinksAction failed", error);
    return { ok: false, error: "The photos were not added. Try again." };
  } finally {
    running.delete(businessId);
  }
}

import { dangerouslyDeleteBySrcImage } from "@vercel/functions";
import { after } from "next/server";
import { logFailure } from "./log-failure";
import { productImageUrl } from "./storage";

// Vercel keeps the resized copies of a photo for 31 days (images.minimumCacheTTL in
// next.config.ts), so whatever removes or replaces a stored file, or stops a photo being
// public, also clears its copies here (docs/decisions/0040 and 0041).

/**
 * How long, in seconds, Supabase's own copies of a stored file may live. Short, because the
 * free plan does not clear them when a file is deleted. Visitors get the resized copies, so
 * this costs almost nothing.
 */
export const storedFileCacheSeconds = "60";

// Vercel's limit per call for clearing by tag; a source image is a kind of tag.
const perCall = 16;
const waitsMs = [0, 300, 1200];

/** Whether Vercel lets this request clear copies. Its package stays silent when it does not. */
function canClear(): boolean {
  const context = (globalThis as Record<symbol, unknown>)[Symbol.for("@vercel/request-context")] as
    { get?: () => { purge?: unknown } | undefined } | undefined;
  return Boolean(context?.get?.()?.purge);
}

/**
 * Clears every resized copy of these photo addresses, as `next/image` was given them. Tries
 * three times, then raises an alert; it never throws. Outside Vercel it does nothing.
 */
export async function clearResizedCopies(addresses: (string | null)[]): Promise<void> {
  const urls = addresses.filter((address) => address !== null);
  if (urls.length > 0 && process.env.VERCEL && !canClear()) {
    logFailure("clearing resized photos is unavailable", new Error("No purge in this request"));
    return;
  }
  for (let from = 0; from < urls.length; from += perCall) {
    const batch = urls.slice(from, from + perCall);
    let failure: unknown;
    let cleared = false;
    for (const wait of waitsMs) {
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      try {
        await dangerouslyDeleteBySrcImage(batch);
        cleared = true;
        break;
      } catch (error) {
        failure = error;
      }
    }
    if (!cleared) logFailure("clearing resized photos failed", failure);
  }
}

/**
 * The same for the stored paths of product photos that buyers may no longer see, after the
 * person has their answer: there can be thousands. A failure raises an alert, no error.
 */
export function closePhotosLater(find: () => Promise<string[]> | string[]): void {
  after(async () => {
    try {
      await clearResizedCopies((await find()).map(productImageUrl));
    } catch (error) {
      logFailure("finding photos to clear failed", error);
    }
  });
}

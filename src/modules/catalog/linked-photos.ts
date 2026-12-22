// The image step of an import (M1 ticket 8): after the rows are saved, the browser
// sends the image links to the server a few at a time. Links are only sent for
// products that had no photos, so importing again adds none twice.
import type { SavedImages } from "./import-save";

/**
 * Links in one call. More than download at once (downloadsAtOnce in image-link-actions.ts),
 * so the next downloads run while earlier pictures are converted.
 */
export const linksPerCall = 24;

export type LinkedPhoto = { productId: string; link: string };
export type PhotoResult = { ok: true } | { ok: false; error: string };
/** One result per link, in order, or why none was tried. `busy` is worth trying again. */
export type PhotosResult =
  { ok: true; results: PhotoResult[] } | { ok: false; error: string; busy?: true };

export type PhotoFailure = { link: string; message: string };
export type PhotoSummary = { added: number; failures: PhotoFailure[] };

// Long enough for a limit per minute to pass, or another tab's call to finish.
const busyWaitMs = 2_000;
const busyRetries = 40;
const notAdded = "The photo was not added. Try again.";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Adds every linked photo, in order, reporting progress after each call. */
export async function addLinkedPhotos(
  add: (photos: LinkedPhoto[]) => Promise<PhotosResult>,
  products: SavedImages[],
  onProgress: (done: number, total: number) => void,
  isCancelled: () => boolean,
): Promise<PhotoSummary> {
  const photos = products.flatMap(({ productId, imageUrls }) =>
    imageUrls.map((link) => ({ productId, link })),
  );
  const summary: PhotoSummary = { added: 0, failures: [] };
  onProgress(0, photos.length);
  for (let start = 0; start < photos.length; start += linksPerCall) {
    const batch = photos.slice(start, start + linksPerCall);
    let answer: PhotosResult | null = null;
    for (let attempt = 0; attempt <= busyRetries; attempt += 1) {
      if (isCancelled()) return summary;
      answer = await add(batch).catch(() => null);
      if (!answer || answer.ok || !answer.busy) break;
      await wait(busyWaitMs);
    }
    for (const [index, { link }] of batch.entries()) {
      const result = answer?.ok ? answer.results[index] : answer;
      if (result?.ok) summary.added += 1;
      else summary.failures.push({ link, message: result?.error ?? notAdded });
    }
    onProgress(start + batch.length, photos.length);
  }
  return summary;
}

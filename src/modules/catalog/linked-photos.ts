// The image step of an import (M1 ticket 8): after the rows are saved, the browser
// sends each image link to the server one at a time. Links are only sent for
// products that had no photos, so importing again adds none twice.
import type { SavedImages } from "./import-save";

export type AddPhoto = (
  productId: string,
  link: string,
) => Promise<{ ok: true } | { ok: false; error: string }>;

export type PhotoFailure = { link: string; message: string };
export type PhotoSummary = { added: number; failures: PhotoFailure[] };

const busyRetries = 3;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Adds every linked photo, in order, reporting progress after each link. */
export async function addLinkedPhotos(
  add: AddPhoto,
  products: SavedImages[],
  onProgress: (done: number, total: number) => void,
  isCancelled: () => boolean,
): Promise<PhotoSummary> {
  const total = products.reduce((sum, product) => sum + product.imageUrls.length, 0);
  const summary: PhotoSummary = { added: 0, failures: [] };
  let done = 0;
  onProgress(done, total);
  for (const product of products) {
    for (const link of product.imageUrls) {
      if (isCancelled()) return summary;
      let result = await add(product.productId, link).catch(() => null);
      // Another tab may be downloading for this business; wait and try again.
      for (
        let attempt = 0;
        attempt < busyRetries && result?.ok === false && /downloading/.test(result.error);
        attempt += 1
      ) {
        await wait(1500);
        result = await add(product.productId, link).catch(() => null);
      }
      if (result?.ok) summary.added += 1;
      else
        summary.failures.push({
          link,
          message: result?.error ?? "The photo was not added. Try again.",
        });
      done += 1;
      onProgress(done, total);
    }
  }
  return summary;
}

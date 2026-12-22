import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addLinkedPhotos,
  type LinkedPhoto,
  linksPerCall,
  type PhotosResult,
} from "./linked-photos";

const products = [
  { productId: "p1", imageUrls: ["https://a.example/1.jpg", "https://a.example/2.jpg"] },
  { productId: "p2", imageUrls: ["https://a.example/3.jpg"] },
];
const allAdded = async (photos: LinkedPhoto[]): Promise<PhotosResult> => ({
  ok: true,
  results: photos.map(() => ({ ok: true })),
});
const never = () => false;

afterEach(() => {
  vi.useRealTimers();
});

describe("addLinkedPhotos", () => {
  it("sends the links in order, a few per call, and reports progress", async () => {
    const links = Array.from({ length: linksPerCall + 3 }, (_, n) => `https://a.example/${n}.jpg`);
    const calls: string[][] = [];
    const progress: string[] = [];
    const summary = await addLinkedPhotos(
      (photos) => {
        calls.push(photos.map((photo) => photo.link));
        return allAdded(photos);
      },
      links.map((link, n) => ({ productId: `p${n}`, imageUrls: [link] })),
      (done, total) => progress.push(`${done}/${total}`),
      never,
    );
    expect(calls).toEqual([links.slice(0, linksPerCall), links.slice(linksPerCall)]);
    expect(progress).toEqual(["0/27", "24/27", "27/27"]);
    expect(summary).toEqual({ added: 27, failures: [] });
  });

  it("collects the links that failed, each with its reason", async () => {
    const summary = await addLinkedPhotos(
      async () => ({
        ok: true,
        results: [{ ok: true }, { ok: false, error: "No image was found." }, { ok: true }],
      }),
      products,
      () => {},
      never,
    );
    expect(summary).toEqual({
      added: 2,
      failures: [{ link: "https://a.example/2.jpg", message: "No image was found." }],
    });
  });

  it("waits while other photos download, for up to the length of a limit", async () => {
    vi.useFakeTimers();
    let tries = 0;
    const adding = addLinkedPhotos(
      async (photos) => {
        tries += 1;
        return tries <= 31 ? { ok: false, busy: true, error: "Busy." } : allAdded(photos);
      },
      products,
      () => {},
      never,
    );
    await vi.advanceTimersByTimeAsync(62_000);
    expect(await adding).toEqual({ added: 3, failures: [] });
    expect(tries).toBe(32);
  });

  it("stops waiting when it never frees up, or when cancelled", async () => {
    vi.useFakeTimers();
    let cancelled = false;
    const busy = async () => ({ ok: false as const, busy: true as const, error: "Busy." });
    const waiting = addLinkedPhotos(busy, products, () => {}, never);
    const stopped = addLinkedPhotos(
      busy,
      products,
      () => {},
      () => cancelled,
    );
    await vi.advanceTimersByTimeAsync(1_000);
    cancelled = true;
    await vi.advanceTimersByTimeAsync(120_000);
    expect((await waiting).failures).toHaveLength(3);
    expect(await stopped).toEqual({ added: 0, failures: [] });
  });

  it("treats a failed request as a failure of its links", async () => {
    const summary = await addLinkedPhotos(
      async () => {
        throw new Error("offline");
      },
      [products[1]!],
      () => {},
      never,
    );
    expect(summary.failures).toEqual([
      { link: "https://a.example/3.jpg", message: "The photo was not added. Try again." },
    ]);
  });
});

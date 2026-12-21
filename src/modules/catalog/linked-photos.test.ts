import { describe, expect, it } from "vitest";
import { addLinkedPhotos, type AddPhoto } from "./linked-photos";

const products = [
  { productId: "p1", imageUrls: ["https://a.example/1.jpg", "https://a.example/2.jpg"] },
  { productId: "p2", imageUrls: ["https://a.example/3.jpg"] },
];

describe("addLinkedPhotos", () => {
  it("adds every link in order, reports progress and collects failures", async () => {
    const calls: string[] = [];
    const add: AddPhoto = async (productId, link) => {
      calls.push(`${productId} ${link}`);
      return link.endsWith("2.jpg")
        ? { ok: false, error: "No image was found at this link." }
        : { ok: true };
    };
    const progress: string[] = [];
    const summary = await addLinkedPhotos(
      add,
      products,
      (done, total) => progress.push(`${done}/${total}`),
      () => false,
    );
    expect(calls).toEqual([
      "p1 https://a.example/1.jpg",
      "p1 https://a.example/2.jpg",
      "p2 https://a.example/3.jpg",
    ]);
    expect(progress).toEqual(["0/3", "1/3", "2/3", "3/3"]);
    expect(summary).toEqual({
      added: 2,
      failures: [{ link: "https://a.example/2.jpg", message: "No image was found at this link." }],
    });
  });

  it("retries a link while another download for the business is running", async () => {
    let tries = 0;
    const add: AddPhoto = async () => {
      tries += 1;
      return tries < 2
        ? { ok: false, error: "Another image is downloading. Try again in a moment." }
        : { ok: true };
    };
    const summary = await addLinkedPhotos(
      add,
      [products[1]!],
      () => {},
      () => false,
    );
    expect(summary).toEqual({ added: 1, failures: [] });
    expect(tries).toBe(2);
  });

  it("treats a failed request as a failure and stops when cancelled", async () => {
    let cancelled = false;
    const add: AddPhoto = async () => {
      cancelled = true;
      throw new Error("offline");
    };
    const summary = await addLinkedPhotos(
      add,
      products,
      () => {},
      () => cancelled,
    );
    expect(summary).toEqual({
      added: 0,
      failures: [
        { link: "https://a.example/1.jpg", message: "The photo was not added. Try again." },
      ],
    });
  });
});

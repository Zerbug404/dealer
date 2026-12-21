import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { toLinkPreviewJpeg, toProductWebp, UnreadableImageError } from "./images";

function photo(width: number, height: number, format: "jpeg" | "png" | "gif") {
  return sharp({
    create: { width, height, channels: 3, background: { r: 8, g: 127, b: 79 } },
  })
    .toFormat(format)
    .toBuffer();
}

describe("toProductWebp", () => {
  it("converts a JPEG to WebP and fits it within 1,600 px", async () => {
    const out = await toProductWebp(await photo(2048, 1536, "jpeg"));
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.width).toBe(1600);
    expect(meta.height).toBe(1200);
  });

  it("refuses images over 2,048 x 2,048 pixels, even small files", async () => {
    const huge = await photo(8000, 8000, "png");
    expect(huge.length).toBeLessThan(2 * 1024 * 1024);
    await expect(toProductWebp(huge)).rejects.toThrow(UnreadableImageError);
  });

  it("keeps small images at their size and converts PNG", async () => {
    const out = await toProductWebp(await photo(300, 200, "png"));
    const meta = await sharp(out).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["webp", 300, 200]);
  });

  it("drops metadata such as EXIF", async () => {
    const withExif = await sharp(await photo(100, 100, "jpeg"))
      .withExif({ IFD0: { Copyright: "secret" } })
      .toBuffer();
    expect((await sharp(withExif).metadata()).exif).toBeDefined();
    expect((await sharp(await toProductWebp(withExif)).metadata()).exif).toBeUndefined();
  });

  it("refuses other formats and bytes that are not an image", async () => {
    await expect(toProductWebp(await photo(10, 10, "gif"))).rejects.toThrow(UnreadableImageError);
    await expect(toProductWebp(new TextEncoder().encode("<svg></svg>"))).rejects.toThrow(
      UnreadableImageError,
    );
    await expect(toProductWebp(new Uint8Array([0xff, 0xd8, 0xff, 0x00]))).rejects.toThrow(
      UnreadableImageError,
    );
  });
});

describe("toLinkPreviewJpeg", () => {
  it("makes a 1,200 x 630 JPEG from a stored WebP", async () => {
    const stored = await toProductWebp(await photo(800, 800, "png"));
    const meta = await sharp(await toLinkPreviewJpeg(stored)).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 1200, 630]);
  });

  it("refuses bytes that are not an image", async () => {
    await expect(toLinkPreviewJpeg(new TextEncoder().encode("nope"))).rejects.toThrow(
      UnreadableImageError,
    );
  });
});

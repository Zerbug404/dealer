import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  toLinkPreviewJpeg,
  toLogoWebp,
  TooManyPixelsError,
  toProductWebp,
  UnreadableImageError,
} from "./images";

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

  it("accepts single-frame GIFs and larger photos from image links only", async () => {
    const gif = await photo(40, 30, "gif");
    const fromGif = await sharp(await toProductWebp(gif, "link")).metadata();
    expect([fromGif.format, fromGif.width, fromGif.height]).toEqual(["webp", 40, 30]);
    const large = await photo(4000, 3000, "jpeg");
    await expect(toProductWebp(large)).rejects.toThrow(UnreadableImageError);
    expect((await sharp(await toProductWebp(large, "link")).metadata()).width).toBe(1600);
  });

  it("takes linked photos up to 25 megapixels and says when one is larger", async () => {
    const most = await photo(5000, 5000, "jpeg");
    expect((await sharp(await toProductWebp(most, "link")).metadata()).width).toBe(1600);
    await expect(toProductWebp(await photo(5001, 5000, "jpeg"), "link")).rejects.toThrow(
      TooManyPixelsError,
    );
  });

  it("refuses animated GIFs from links", async () => {
    // Two different 10 x 20 frames stacked into one 10 x 40 strip.
    const raw = Buffer.alloc(10 * 40 * 3);
    raw.fill(255, 600);
    const animated = await sharp(raw, {
      raw: { width: 10, height: 40, channels: 3, pageHeight: 20 },
    })
      .gif({ loop: 0, delay: [100, 100] })
      .toBuffer();
    expect((await sharp(animated).metadata()).pages).toBe(2);
    await expect(toProductWebp(animated, "link")).rejects.toThrow(UnreadableImageError);
  });
});

describe("toLogoWebp", () => {
  it("keeps the whole logo and its transparency, within 512 px", async () => {
    const wide = await sharp({
      create: { width: 1200, height: 300, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .png()
      .toBuffer();
    const meta = await sharp(await toLogoWebp(wide)).metadata();
    expect([meta.format, meta.width, meta.height, meta.hasAlpha]).toEqual(["webp", 512, 128, true]);
  });

  it("does not enlarge a small logo, and drops metadata", async () => {
    const small = await sharp(await photo(90, 40, "jpeg"))
      .withExif({ IFD0: { Copyright: "secret" } })
      .toBuffer();
    const meta = await sharp(await toLogoWebp(small)).metadata();
    expect([meta.width, meta.height, meta.exif]).toEqual([90, 40, undefined]);
  });

  it("refuses GIF, SVG and images over 2,048 x 2,048 pixels", async () => {
    for (const bytes of [
      await photo(10, 10, "gif"),
      new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>"),
      await photo(5000, 5000, "png"),
    ]) {
      await expect(toLogoWebp(bytes)).rejects.toThrow(UnreadableImageError);
    }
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

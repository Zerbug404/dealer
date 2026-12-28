import { afterEach, describe, expect, it, vi } from "vitest";
import { isPhotoPath, ownPhotoUrl, photoPathOf } from "./photo-path";

const id = "0b8f6f0e-6f3c-4a55-9f0e-0d5e3c1f7a11";
const path = `${id}/${id}/${id}.webp`;

afterEach(() => vi.unstubAllEnvs());

describe("photo addresses", () => {
  it("know the names we give photos, and no others", () => {
    expect(isPhotoPath(path)).toBe(true);
    expect(isPhotoPath(`${id}/categories/${id}.webp`)).toBe(true);
    for (const bad of [
      "",
      `${id}/${id}.webp`,
      `${id}/other/${id}.webp`,
      `${id}/${id}/${id}.png`,
      `${id}/../${id}/${id}.webp`,
      `${path}?x`,
      `${path}\n`,
    ]) {
      expect(isPhotoPath(bad)).toBe(false);
    }
  });

  it("give a person's own photos in fixed widths", () => {
    expect(ownPhotoUrl(path, 100)).toBe(`/images/own/${path}?w=128`);
    expect(ownPhotoUrl(path, 3840)).toBe(`/images/own/${path}?w=1600`);
  });

  it("find our photo behind a new or an old link", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321/");
    const site = "https://dealer.test";
    expect(photoPathOf(`${site}/images/${path}`, site)).toBe(path);
    const old = "http://127.0.0.1:54321/storage/v1/object/public";
    expect(photoPathOf(`${old}/product-images/${path}`, site)).toBe(path);
    for (const link of [
      `https://dealer.test.evil.test/images/${path}`,
      `${site}/images/own/${path}`,
      `${site}/images/${path}?w=1`,
      `${old}/logos/${path}`,
    ]) {
      expect(photoPathOf(link, site)).toBeNull();
    }
  });
});

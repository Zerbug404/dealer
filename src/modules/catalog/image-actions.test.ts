import { eq } from "drizzle-orm";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { productImageUrl } from "@/lib/storage";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import {
  removeProductImageAction,
  setProductCoverAction,
  uploadProductImageAction,
} from "./image-actions";
import { businesses } from "@/modules/accounts/schema";
import { products } from "./schema";

const session = vi.hoisted(() => ({ userId: null as string | null }));
const storage = vi.hoisted(() => ({
  files: new Set<string>(),
  failUpload: false,
  lastBody: null as Uint8Array | null,
}));

// The resized copies that would be cleared, by address.
const cleared = vi.hoisted(() => [] as (string | null)[]);
vi.mock("@/lib/photo-cache", () => ({
  storedFileCacheSeconds: "60",
  clearResizedCopies: async (urls: (string | null)[]) => void cleared.push(...urls),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    storage: {
      from: () => ({
        upload: async (path: string, body: Uint8Array) => {
          if (storage.failUpload) return { error: new Error("upload failed") };
          storage.files.add(path);
          storage.lastBody = body;
          return { error: null };
        },
        remove: async (paths: string[]) => {
          for (const path of paths) storage.files.delete(path);
          return { error: null };
        },
      }),
    },
  }),
}));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("redirect:/sign-in");
    return { id: session.userId, email: "person@example.test" };
  },
}));

// A real phone-style JPEG: the server converts every upload to WebP.
const jpegBytes = await sharp({
  create: { width: 64, height: 48, channels: 3, background: { r: 8, g: 127, b: 79 } },
})
  .jpeg()
  .toBuffer();
const photo = () => new File([new Uint8Array(jpegBytes)], "photo.jpg", { type: "image/jpeg" });

function imageForm(file: File) {
  const data = new FormData();
  data.set("image", file);
  return data;
}

async function productOf(businessId: string) {
  const [row] = await admin()
    .insert(products)
    .values({ businessId, name: "Cable" })
    .returning({ id: products.id });
  return row!.id;
}

async function storedImages(productId: string) {
  const [row] = await admin()
    .select({ images: products.images })
    .from(products)
    .where(eq(products.id, productId));
  return row?.images;
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  cleared.length = 0;
  session.userId = null;
  storage.files.clear();
  storage.failUpload = false;
  storage.lastBody = null;
});

describe("product image actions", () => {
  it("lets staff upload, set the cover and remove images", async () => {
    const a = await createBusiness();
    session.userId = await addMember(a.businessId, "staff");
    const product = await productOf(a.businessId);

    const first = await uploadProductImageAction(a.slug, product, imageForm(photo()));
    const second = await uploadProductImageAction(a.slug, product, imageForm(photo()));
    expect(first.ok && second.ok).toBe(true);
    if (!second.ok) return;
    const [one, two] = second.images;
    expect(one).toMatch(new RegExp(`^${a.businessId}/${product}/[0-9a-f-]{36}\\.webp$`));
    expect(storage.files).toEqual(new Set([one, two]));
    expect((await sharp(storage.lastBody!).metadata()).format).toBe("webp");

    expect(await setProductCoverAction(a.slug, product, two!)).toEqual({
      ok: true,
      images: [two, one],
    });
    expect(await removeProductImageAction(a.slug, product, two!)).toEqual({
      ok: true,
      images: [one],
    });
    expect(storage.files).toEqual(new Set([one]));
    expect(cleared).toEqual([productImageUrl(two!)]);
  });

  it("refuses files that are not WebP, too large, or past the limit", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const product = await productOf(a.businessId);
    const png = new File(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6, 7, 8, 9])],
      "a.png",
    );
    expect(await uploadProductImageAction(a.slug, product, imageForm(png))).toMatchObject({
      ok: false,
    });
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], "big.webp");
    expect(await uploadProductImageAction(a.slug, product, imageForm(big))).toEqual({
      ok: false,
      error: "The image must be 2 MB or smaller.",
    });
    for (let index = 0; index < 8; index += 1) {
      await uploadProductImageAction(a.slug, product, imageForm(photo()));
    }
    expect(await uploadProductImageAction(a.slug, product, imageForm(photo()))).toEqual({
      ok: false,
      error: "A product can have up to 8 images.",
    });
    expect(storage.files.size).toBe(8);
  });

  it("stores nothing when the upload fails", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const product = await productOf(a.businessId);
    storage.failUpload = true;
    expect(await uploadProductImageAction(a.slug, product, imageForm(photo()))).toMatchObject({
      ok: false,
    });
    expect(await storedImages(product)).toEqual([]);
  });

  it("never touches another business's product", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    const product = await productOf(a.businessId);
    session.userId = a.userId;
    const added = await uploadProductImageAction(a.slug, product, imageForm(photo()));
    if (!added.ok) throw new Error("upload failed");
    const path = added.images[0]!;

    session.userId = b.userId;
    const refused = { ok: false, error: "This product was not found. Reload the page." };
    // B's owner with B's address and A's product, or with A's address.
    expect(await uploadProductImageAction(b.slug, product, imageForm(photo()))).toEqual(refused);
    expect(await uploadProductImageAction(a.slug, product, imageForm(photo()))).toEqual(refused);
    expect(await removeProductImageAction(b.slug, product, path)).toEqual(refused);
    expect(await removeProductImageAction(a.slug, product, path)).toEqual(refused);
    expect(await setProductCoverAction(b.slug, product, path)).toEqual(refused);
    expect(await setProductCoverAction(a.slug, product, path)).toEqual(refused);
    expect(await storedImages(product)).toEqual([path]);
    expect(storage.files).toEqual(new Set([path]));
  });

  it("refuses a photo path that belongs to another product", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const first = await productOf(a.businessId);
    const second = await productOf(a.businessId);
    const added = await uploadProductImageAction(a.slug, first, imageForm(photo()));
    if (!added.ok) throw new Error("upload failed");
    const path = added.images[0]!;
    const refused = { ok: false, error: "This product was not found. Reload the page." };
    expect(await removeProductImageAction(a.slug, second, path)).toEqual(refused);
    expect(await setProductCoverAction(a.slug, second, path)).toEqual(refused);
    expect(await storedImages(first)).toEqual([path]);
    expect(storage.files).toEqual(new Set([path]));
  });

  it("refuses changes for a suspended business", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const product = await productOf(a.businessId);
    await admin()
      .update(businesses)
      .set({ status: "suspended" })
      .where(eq(businesses.id, a.businessId));
    expect(await uploadProductImageAction(a.slug, product, imageForm(photo()))).toEqual({
      ok: false,
      error: "This product was not found. Reload the page.",
    });
    expect(storage.files.size).toBe(0);
  });

  it("requires a signed-in user", async () => {
    await expect(
      uploadProductImageAction("any", crypto.randomUUID(), imageForm(photo())),
    ).rejects.toThrow("redirect:/sign-in");
  });
});

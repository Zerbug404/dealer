import { eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { businesses } from "@/modules/accounts/schema";
import { addProductImageFromLinkAction } from "./image-link-actions";
import { products } from "./schema";

const session = vi.hoisted(() => ({ userId: null as string | null }));
const storage = vi.hoisted(() => ({
  files: new Set<string>(),
  lastBody: null as Uint8Array | null,
}));
const remote = vi.hoisted(() => ({
  fetched: [] as string[],
  answer: null as null | (() => Promise<Buffer>),
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    storage: {
      from: () => ({
        upload: async (path: string, body: Uint8Array) => {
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
// The guarded download has its own tests (src/lib/remote-image.test.ts); here it is
// replaced so no request leaves the machine. The link checks stay real.
vi.mock("@/lib/remote-image", async (original) => ({
  ...(await original<typeof import("@/lib/remote-image")>()),
  fetchRemoteImage: async (link: string) => {
    remote.fetched.push(link);
    return remote.answer!();
  },
}));

const gif = await sharp({
  create: { width: 64, height: 48, channels: 3, background: { r: 8, g: 127, b: 79 } },
})
  .gif()
  .toBuffer();
const link = "https://cdn.example.com/photos/cable.gif";
const refused = { ok: false, error: "This product was not found. Reload the page." };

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
  session.userId = null;
  storage.files.clear();
  storage.lastBody = null;
  remote.fetched = [];
  remote.answer = async () => gif;
});

describe("addProductImageFromLinkAction", () => {
  it("stops a business that asks for too many, before downloading, and no other", async () => {
    const a = await createBusiness();
    const b = await createBusiness();
    // As if the business had used up this minute, and the next if the test crosses into it.
    await admin().execute(sql`insert into rate_limits (key, window_start, window_seconds, count)
      select ${`image-link:business:${a.businessId}`},
        to_timestamp(floor(extract(epoch from now()) / 60) * 60 + n * 60), 60, 240
      from generate_series(0, 1) n`);
    session.userId = a.userId;
    expect(
      await addProductImageFromLinkAction(a.slug, await productOf(a.businessId), link),
    ).toEqual({ ok: false, error: "Too many images at once. Try again in a minute." });
    expect(remote.fetched).toEqual([]);
    session.userId = b.userId;
    expect(
      await addProductImageFromLinkAction(b.slug, await productOf(b.businessId), link),
    ).toMatchObject({ ok: true });
  });

  it("lets staff add an image from a link, stored as WebP", async () => {
    const a = await createBusiness();
    session.userId = await addMember(a.businessId, "staff");
    const product = await productOf(a.businessId);
    const result = await addProductImageFromLinkAction(a.slug, product, link);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.images[0]).toMatch(
      new RegExp(`^${a.businessId}/${product}/[0-9a-f-]{36}\\.webp$`),
    );
    expect(await storedImages(product)).toEqual(result.images);
    expect((await sharp(storage.lastBody!).metadata()).format).toBe("webp");
    expect(remote.fetched).toEqual([link]);
  });

  it("refuses links that are not public https addresses without fetching them", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const product = await productOf(a.businessId);
    for (const bad of [
      "http://cdn.example.com/a.jpg",
      "https://127.0.0.1/a.jpg",
      "https://printer.local/a.jpg",
      "https://cdn.example.com:8443/a.jpg",
      "not a link",
      `https://cdn.example.com/${"a".repeat(2100)}`,
    ]) {
      expect(await addProductImageFromLinkAction(a.slug, product, bad)).toEqual({
        ok: false,
        error: "Image links must be full https:// web addresses.",
      });
    }
    expect(remote.fetched).toEqual([]);
  });

  it("explains download failures and content that is not an image", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const product = await productOf(a.businessId);
    const { RemoteImageError } = await import("@/lib/remote-image");
    remote.answer = async () => {
      throw new RemoteImageError("This link points to a private address.");
    };
    expect(await addProductImageFromLinkAction(a.slug, product, link)).toEqual({
      ok: false,
      error: "This link points to a private address.",
    });
    remote.answer = async () => Buffer.from("<html>not an image</html>");
    expect(await addProductImageFromLinkAction(a.slug, product, link)).toEqual({
      ok: false,
      error: "This link is not a PNG, JPG, WebP or GIF image.",
    });
    expect(await storedImages(product)).toEqual([]);
    expect(storage.files.size).toBe(0);
  });

  it("stops at 8 images without downloading more", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const product = await productOf(a.businessId);
    for (let index = 0; index < 8; index += 1) {
      expect((await addProductImageFromLinkAction(a.slug, product, link)).ok).toBe(true);
    }
    expect(await addProductImageFromLinkAction(a.slug, product, link)).toEqual({
      ok: false,
      error: "A product can have up to 8 images.",
    });
    expect(remote.fetched).toHaveLength(8);
  });

  it("downloads one image per business at a time", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const product = await productOf(a.businessId);
    let release!: () => void;
    remote.answer = () => new Promise((resolve) => (release = () => resolve(gif)));
    const first = addProductImageFromLinkAction(a.slug, product, link);
    await expect.poll(() => remote.fetched.length).toBe(1);
    expect(await addProductImageFromLinkAction(a.slug, product, link)).toEqual({
      ok: false,
      error: "Another image is downloading. Try again in a moment.",
    });
    release();
    expect((await first).ok).toBe(true);
    remote.answer = async () => gif;
    expect((await addProductImageFromLinkAction(a.slug, product, link)).ok).toBe(true);
  });

  it("never fetches for or changes another business's product", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    const product = await productOf(a.businessId);
    session.userId = b.userId;
    expect(await addProductImageFromLinkAction(b.slug, product, link)).toEqual(refused);
    expect(await addProductImageFromLinkAction(a.slug, product, link)).toEqual(refused);
    expect(remote.fetched).toEqual([]);
    expect(await storedImages(product)).toEqual([]);
  });

  it("refuses a suspended business and signed-out requests", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const product = await productOf(a.businessId);
    await admin()
      .update(businesses)
      .set({ status: "suspended" })
      .where(eq(businesses.id, a.businessId));
    expect(await addProductImageFromLinkAction(a.slug, product, link)).toEqual(refused);
    session.userId = null;
    await expect(addProductImageFromLinkAction(a.slug, product, link)).rejects.toThrow(
      "redirect:/sign-in",
    );
    expect(remote.fetched).toEqual([]);
  });
});

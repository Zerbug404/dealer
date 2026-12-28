import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { businesses } from "@/modules/accounts/schema";
import { addPhotosFromLinksAction } from "./image-link-actions";
import { products } from "./schema";

const session = vi.hoisted(() => ({ userId: null as string | null }));
const storage = vi.hoisted(() => ({
  files: new Set<string>(),
  lastBody: null as Uint8Array | null,
  broken: false,
  widths: new Map<string, Promise<number>>(),
}));
const remote = vi.hoisted(() => ({
  fetched: [] as string[],
  answer: null as null | ((link: string) => Promise<Buffer>),
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/site-origin", () => ({ siteOrigin: async () => "https://www.dealer.test" }));
// Our own photos that anyone may see.
const own = vi.hoisted(() => new Map<string, Uint8Array>());
vi.mock("@/lib/photo-files", () => ({
  readPublicPhoto: async (path: string) => own.get(path) ?? null,
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    storage: {
      from: () => ({
        upload: async (path: string, body: Uint8Array) => {
          if (storage.broken) throw new Error("storage is down");
          storage.files.add(path);
          storage.lastBody = body;
          storage.widths.set(
            path,
            sharp(body)
              .metadata()
              .then((meta) => meta.width),
          );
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
    return remote.answer!(link);
  },
}));

const gif = await sharp({
  create: { width: 64, height: 48, channels: 3, background: { r: 8, g: 127, b: 79 } },
})
  .gif()
  .toBuffer();
const link = "https://cdn.example.com/photos/cable.gif";
const notFound = { ok: false, error: "This product was not found. Reload the page." };
const noBusiness = { ok: false, error: "This business was not found. Reload the page." };

/** Sends links for one product and returns the answer for each, or the refusal of them all. */
async function add(slug: string, productId: string, ...links: string[]) {
  const answer = await addPhotosFromLinksAction(
    slug,
    links.map((item) => ({ productId, link: item })),
  );
  return answer.ok ? answer.results : answer;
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
  session.userId = null;
  storage.files.clear();
  storage.lastBody = null;
  remote.fetched = [];
  remote.answer = async () => gif;
});

describe("addPhotosFromLinksAction", () => {
  it("reads links from a product export in our own storage, when anyone may see them", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const product = await productOf(a.businessId);
    const name = () => `${randomUUID()}/${randomUUID()}/${randomUUID()}.webp`;
    const [open, hidden] = [name(), name()];
    own.set(open, await sharp(gif).webp().toBuffer());
    const site = "https://www.dealer.test/images";
    expect(await add(a.slug, product, `${site}/${open}`, `${site}/${hidden}`)).toEqual([
      { ok: true },
      { ok: false, error: "No image was found at this link." },
    ]);
    expect(remote.fetched).toEqual([]);
    expect(await storedImages(product)).toHaveLength(1);
  });

  it("stops a business that asks for too many, before downloading, and no other", async () => {
    const a = await createBusiness();
    const b = await createBusiness();
    // As if the business had used up this minute, and the next if the test crosses into it.
    await admin().execute(sql`insert into rate_limits (key, window_start, window_seconds, count)
      select ${`image-link:business:${a.businessId}`},
        to_timestamp(floor(extract(epoch from now()) / 60) * 60 + n * 60), 60, 719
      from generate_series(0, 1) n`);
    session.userId = a.userId;
    // Each link counts: one is left, and two are asked for.
    expect(await add(a.slug, await productOf(a.businessId), link, link)).toEqual({
      ok: false,
      busy: true,
      error: "Too many photos at once. Try again in a minute.",
    });
    expect(remote.fetched).toEqual([]);
    session.userId = b.userId;
    expect(await add(b.slug, await productOf(b.businessId), link)).toEqual([{ ok: true }]);
  });

  it("lets staff add images from links, stored as WebP", async () => {
    const a = await createBusiness();
    session.userId = await addMember(a.businessId, "staff");
    const product = await productOf(a.businessId);
    expect(await add(a.slug, product, link)).toEqual([{ ok: true }]);
    const images = await storedImages(product);
    expect(images).toHaveLength(1);
    expect(images![0]).toMatch(new RegExp(`^${a.businessId}/${product}/[0-9a-f-]{36}\\.webp$`));
    expect((await sharp(storage.lastBody!).metadata()).format).toBe("webp");
    expect(remote.fetched).toEqual([link]);
  });

  it("downloads the links together but keeps each product's photos in order", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const product = await productOf(a.businessId);
    const sizes = [30, 20, 10];
    const waiting: (() => void)[] = [];
    remote.answer = async (href) => {
      const width = Number(new URL(href).searchParams.get("w"));
      await new Promise<void>((resolve) => waiting.push(resolve));
      return sharp({ create: { width, height: 10, channels: 3, background: "red" } })
        .png()
        .toBuffer();
    };
    const adding = add(a.slug, product, ...sizes.map((w) => `${link}?w=${w}`));
    await expect.poll(() => waiting.length).toBe(3);
    // The last link answers first.
    for (const release of waiting.toReversed()) {
      release();
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(await adding).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    const widths = (await storedImages(product))!.map((path) => storage.widths.get(path));
    expect(await Promise.all(widths)).toEqual(sizes);
  });

  it("holds at most 12 downloads at once and starts the next as one finishes", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const all = await Promise.all(Array.from({ length: 3 }, () => productOf(a.businessId)));
    const waiting: (() => void)[] = [];
    remote.answer = () => new Promise((resolve) => waiting.push(() => resolve(gif)));
    const adding = addPhotosFromLinksAction(
      a.slug,
      Array.from({ length: 24 }, (_, n) => ({ productId: all[n % 3]!, link: `${link}?${n}` })),
    );
    await expect.poll(() => remote.fetched.length).toBe(12);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(remote.fetched).toHaveLength(12);
    waiting.shift()!();
    await expect.poll(() => remote.fetched.length).toBe(13);
    // One that fails gives its place to the next too.
    remote.answer = () => Promise.reject(new Error("connection lost"));
    for (const release of waiting) release();
    const answer = await adding;
    expect(remote.fetched).toHaveLength(24);
    expect(answer.ok && answer.results.filter((result) => result.ok)).toHaveLength(13);
  });

  it("starts no download late in a call, and says so for each link", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const all = await Promise.all(Array.from({ length: 13 }, () => productOf(a.businessId)));
    const now = vi.spyOn(Date, "now");
    remote.answer = async () => {
      await expect.poll(() => remote.fetched.length).toBe(12);
      now.mockReturnValue(performance.timeOrigin + performance.now() + 91_000);
      return gif;
    };
    const answer = await addPhotosFromLinksAction(
      a.slug,
      all.map((productId) => ({ productId, link })),
    );
    now.mockRestore();
    expect(remote.fetched).toHaveLength(12);
    expect(answer.ok && answer.results.at(-1)).toEqual({
      ok: false,
      error: "The image could not be added. Try again.",
    });
    expect(answer.ok && answer.results.filter((result) => result.ok)).toHaveLength(12);
  });

  it("converts nothing very late in a call", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const now = vi.spyOn(Date, "now");
    remote.answer = async () => {
      now.mockReturnValue(performance.timeOrigin + performance.now() + 201_000);
      return gif;
    };
    const answer = await add(a.slug, await productOf(a.businessId), link);
    now.mockRestore();
    expect(answer).toEqual([{ ok: false, error: "The image could not be added. Try again." }]);
    expect(storage.files.size).toBe(0);
  });

  it("counts a person's links across their businesses", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    await admin().execute(sql`insert into rate_limits (key, window_start, window_seconds, count)
      select ${`image-link:user:${a.userId}`},
        to_timestamp(floor(extract(epoch from now()) / 60) * 60 + n * 60), 60, 720
      from generate_series(0, 1) n`);
    expect(await add(a.slug, await productOf(a.businessId), link)).toMatchObject({ busy: true });
    expect(remote.fetched).toEqual([]);
  });

  it("refuses links that are not public https addresses without fetching them", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const bad = [
      "http://cdn.example.com/a.jpg",
      "https://127.0.0.1/a.jpg",
      "https://printer.local/a.jpg",
      "https://cdn.example.com:8443/a.jpg",
      "not a link",
      `https://cdn.example.com/${"a".repeat(2100)}`,
    ];
    expect(await add(a.slug, await productOf(a.businessId), ...bad)).toEqual(
      bad.map(() => ({ ok: false, error: "Image links must be full https:// web addresses." })),
    );
    expect(remote.fetched).toEqual([]);
  });

  it("explains each failure and still adds the other photos", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const product = await productOf(a.businessId);
    const { RemoteImageError } = await import("@/lib/remote-image");
    remote.answer = async (href) => {
      if (href.endsWith("?private")) throw new RemoteImageError("This link cannot be used.");
      return href.endsWith("?page") ? Buffer.from("<html>not an image</html>") : gif;
    };
    expect(await add(a.slug, product, `${link}?private`, `${link}?page`, link)).toEqual([
      { ok: false, error: "This link cannot be used." },
      { ok: false, error: "This link is not a PNG, JPG, WebP or GIF image." },
      { ok: true },
    ]);
    expect(await storedImages(product)).toHaveLength(1);
    expect(storage.files.size).toBe(1);
  });

  it("says when a photo has too many pixels", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const large = await sharp({
      create: { width: 6000, height: 5000, channels: 3, background: { r: 8, g: 127, b: 79 } },
    })
      .jpeg()
      .toBuffer();
    remote.answer = async () => large;
    expect(await add(a.slug, await productOf(a.businessId), link)).toEqual([
      { ok: false, error: "This photo is larger than 25 megapixels. Use a smaller one." },
    ]);
    expect(storage.files.size).toBe(0);
  });

  it("stops at 8 images without downloading more, and takes at most 24 links", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const product = await productOf(a.businessId);
    const eight = Array.from({ length: 8 }, () => link);
    expect(await add(a.slug, product, ...eight, ...eight, ...eight, link)).toMatchObject({
      ok: false,
    });
    expect(await add(a.slug, product)).toMatchObject({ ok: false });
    expect(remote.fetched).toEqual([]);
    expect(await add(a.slug, product, ...eight)).toEqual(eight.map(() => ({ ok: true })));
    expect(await add(a.slug, product, link)).toEqual([
      { ok: false, error: "A product can have up to 8 images." },
    ]);
    expect(remote.fetched).toHaveLength(8);
    expect(await storedImages(product)).toHaveLength(8);
  });

  it("downloads only as many as the product has room for", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const product = await productOf(a.businessId);
    await add(a.slug, product, ...Array.from({ length: 7 }, () => link));
    remote.fetched = [];
    expect(await add(a.slug, product, link, `${link}?2`)).toEqual([
      { ok: true },
      { ok: false, error: "A product can have up to 8 images." },
    ]);
    expect(remote.fetched).toEqual([link]);
  });

  it("answers for every link when storage breaks", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const product = await productOf(a.businessId);
    storage.broken = true;
    const failed = { ok: false, error: "The image was not added. Try again." };
    expect(await add(a.slug, product, link, link)).toEqual([failed, failed]);
    storage.broken = false;
    expect(await add(a.slug, product, link)).toEqual([{ ok: true }]);
  });

  it("answers one call per business at a time", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const product = await productOf(a.businessId);
    let release!: () => void;
    remote.answer = () => new Promise((resolve) => (release = () => resolve(gif)));
    const first = add(a.slug, product, link);
    await expect.poll(() => remote.fetched.length).toBe(1);
    expect(await add(a.slug, product, link)).toEqual({
      ok: false,
      busy: true,
      error: "Other photos are downloading. Try again in a moment.",
    });
    release();
    expect(await first).toEqual([{ ok: true }]);
    remote.answer = async () => gif;
    expect(await add(a.slug, product, link)).toEqual([{ ok: true }]);
  });

  it("never fetches for or changes another business's product", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    const [ofA, ofB] = [await productOf(a.businessId), await productOf(b.businessId)];
    session.userId = b.userId;
    expect(
      await addPhotosFromLinksAction(b.slug, [
        { productId: ofA, link: `${link}?a` },
        { productId: ofB, link },
        { productId: "not an id", link: `${link}?c` },
      ]),
    ).toEqual({ ok: true, results: [notFound, { ok: true }, notFound] });
    expect(await add(a.slug, ofA, link)).toEqual(noBusiness);
    expect(remote.fetched).toEqual([link]);
    expect(await storedImages(ofA)).toEqual([]);
  });

  it("refuses a suspended business and signed-out requests", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const product = await productOf(a.businessId);
    await admin()
      .update(businesses)
      .set({ status: "suspended" })
      .where(eq(businesses.id, a.businessId));
    expect(await add(a.slug, product, link)).toEqual(noBusiness);
    session.userId = null;
    await expect(add(a.slug, product, link)).rejects.toThrow("redirect:/sign-in");
    expect(remote.fetched).toEqual([]);
  });
});

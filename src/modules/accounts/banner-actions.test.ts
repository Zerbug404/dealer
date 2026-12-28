import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { bannerUrl } from "@/lib/storage";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import {
  discardWaitingBannersAction,
  removeStoreBannerAction,
  removeStoreBannerPhoneAction,
  uploadStoreBannerAction,
  uploadStoreBannerPhoneAction,
} from "./banner-actions";
import { getStorefrontSettings } from "./businesses";
import { businesses } from "./schema";

const session = vi.hoisted(() => ({ userId: null as string | null }));
const storage = vi.hoisted(() => ({
  files: new Set<string>(),
  created: new Map<string, string>(),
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
          storage.files.add(path);
          storage.lastBody = body;
          return { error: null };
        },
        list: async (folder: string) => ({
          data: [...storage.files]
            .filter((path) => path.startsWith(`${folder}/`))
            .map((path) => ({
              name: path.slice(folder.length + 1),
              created_at: storage.created.get(path) ?? new Date().toISOString(),
            })),
          error: null,
        }),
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

const wide = await sharp({
  create: { width: 3000, height: 1000, channels: 3, background: { r: 8, g: 127, b: 79 } },
})
  .jpeg()
  .toBuffer();
function bannerForm(bytes: Uint8Array<ArrayBuffer> = new Uint8Array(wide)) {
  const data = new FormData();
  data.set("banner", new File([bytes], "banner.jpg", { type: "image/jpeg" }));
  return data;
}
const ownerOnly = { ok: false, error: "Only an owner can change the storefront." };

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  cleared.length = 0;
  session.userId = null;
  storage.files.clear();
  storage.created.clear();
  storage.lastBody = null;
});

describe("store banner actions", () => {
  it("lets an owner add banners as WebP at most 2,400 px wide, off until turned on", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const result = await uploadStoreBannerAction(a.slug, bannerForm());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [slide] = result.banners.slides;
    expect(slide!.path).toMatch(new RegExp(`^${a.businessId}/[0-9a-f-]{36}\\.webp$`));
    expect(result.banners.enabled).toBe(false);
    // Buyers see it once the owner saves the page.
    expect(slide!.waiting).toBe(true);
    expect(storage.files).toEqual(new Set([slide!.path]));
    const meta = await sharp(storage.lastBody!).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["webp", 2400, 800]);
    expect((await getStorefrontSettings(a.businessId, a.userId)).settings.banners).toEqual(
      result.banners,
    );
  });

  it("removes a banner and its file", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const added = await uploadStoreBannerAction(a.slug, bannerForm());
    if (!added.ok) throw new Error(added.error);
    const path = added.banners.slides[0]!.path;
    expect(await removeStoreBannerAction(a.slug, path)).toEqual({
      ok: true,
      banners: { enabled: false, slides: [] },
    });
    expect(storage.files.size).toBe(0);
    expect(cleared).toEqual([bannerUrl(path)]);
    expect(await removeStoreBannerAction(a.slug, path)).toMatchObject({ ok: false });
  });

  it("accepts optimised images up to 3 MB, refuses larger or unreadable ones and a seventh banner", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    expect(
      await uploadStoreBannerAction(a.slug, bannerForm(new TextEncoder().encode("<svg/>"))),
    ).toMatchObject({ ok: false });
    expect(
      await uploadStoreBannerAction(a.slug, bannerForm(new Uint8Array(3 * 1024 * 1024 + 1))),
    ).toEqual({ ok: false, error: "This image is too large. Try another." });
    // A 3 MB upload (bytes after the JPEG's end are ignored when decoding) is accepted.
    const large = new Uint8Array(3 * 1024 * 1024);
    large.set(wide);
    expect((await uploadStoreBannerAction(a.slug, bannerForm(large))).ok).toBe(true);
    expect(storage.lastBody!.length).toBeLessThan(2 * 1024 * 1024);
    for (let index = 0; index < 5; index += 1) {
      expect((await uploadStoreBannerAction(a.slug, bannerForm())).ok).toBe(true);
    }
    expect(await uploadStoreBannerAction(a.slug, bannerForm())).toEqual({
      ok: false,
      error: "A store can have up to 6 banners.",
    });
    expect(storage.files.size).toBe(6);
  });

  it("clears old files no banner uses before uploading, and keeps recent ones", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const old = `${a.businessId}/${crypto.randomUUID()}.webp`;
    const recent = `${a.businessId}/${crypto.randomUUID()}.webp`;
    storage.files.add(old);
    storage.created.set(old, new Date(Date.now() - 60 * 60 * 1000).toISOString());
    storage.files.add(recent);
    const added = await uploadStoreBannerAction(a.slug, bannerForm());
    if (!added.ok) throw new Error(added.error);
    expect(storage.files.has(old)).toBe(false);
    expect(cleared).toEqual([bannerUrl(old)]);
    expect(storage.files.has(recent)).toBe(true);
    expect(storage.files.has(added.banners.slides[0]!.path)).toBe(true);
  });

  it("refuses staff, other businesses and suspended businesses", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    session.userId = a.userId;
    const added = await uploadStoreBannerAction(a.slug, bannerForm());
    if (!added.ok) throw new Error(added.error);
    const path = added.banners.slides[0]!.path;

    session.userId = await addMember(a.businessId, "staff");
    expect(await uploadStoreBannerAction(a.slug, bannerForm())).toEqual(ownerOnly);
    expect(await removeStoreBannerAction(a.slug, path)).toEqual(ownerOnly);
    session.userId = b.userId;
    expect(await uploadStoreBannerAction(a.slug, bannerForm())).toEqual(ownerOnly);
    expect(await removeStoreBannerAction(a.slug, path)).toEqual(ownerOnly);
    expect(await removeStoreBannerAction(b.slug, path)).toMatchObject({ ok: false });
    expect(await discardWaitingBannersAction(a.slug, [path])).toEqual(ownerOnly);
    expect(await discardWaitingBannersAction(b.slug, [path])).toMatchObject({ ok: true });
    expect(storage.files).toEqual(new Set([path]));

    session.userId = a.userId;
    await admin()
      .update(businesses)
      .set({ status: "suspended" })
      .where(eq(businesses.id, a.businessId));
    expect(await uploadStoreBannerAction(a.slug, bannerForm())).toEqual(ownerOnly);
    expect(storage.files).toEqual(new Set([path]));
  });

  it("adds, replaces and removes a phone picture, deleting files no banner uses", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const added = await uploadStoreBannerAction(a.slug, bannerForm());
    if (!added.ok) throw new Error(added.error);
    const path = added.banners.slides[0]!.path;

    const first = await uploadStoreBannerPhoneAction(a.slug, path, bannerForm());
    if (!first.ok) throw new Error(first.error);
    const phone = first.banners.slides[0]!.phonePath;
    expect(phone).toMatch(new RegExp(`^${a.businessId}/[0-9a-f-]{36}\\.webp$`));
    expect(phone).not.toBe(path);
    const meta = await sharp(storage.lastBody!).metadata();
    expect([meta.format, meta.width]).toEqual(["webp", 1600]);

    const second = await uploadStoreBannerPhoneAction(a.slug, path, bannerForm());
    if (!second.ok) throw new Error(second.error);
    const replacement = second.banners.slides[0]!.phonePath;
    expect(storage.files).toEqual(new Set([path, replacement]));

    const cleared = await removeStoreBannerPhoneAction(a.slug, path);
    expect(cleared.ok && cleared.banners.slides[0]!.phonePath).toBe("");
    expect(storage.files).toEqual(new Set([path]));

    // Removing a banner deletes its phone picture too.
    await uploadStoreBannerPhoneAction(a.slug, path, bannerForm());
    expect(storage.files.size).toBe(2);
    await removeStoreBannerAction(a.slug, path);
    expect(storage.files.size).toBe(0);
  });

  it("undoes a new banner with both its files", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const added = await uploadStoreBannerAction(a.slug, bannerForm());
    if (!added.ok) throw new Error(added.error);
    const path = added.banners.slides[0]!.path;
    await uploadStoreBannerPhoneAction(a.slug, path, bannerForm());
    const undone = await discardWaitingBannersAction(a.slug, [path]);
    expect(undone.ok && undone.banners.slides).toEqual([]);
    expect(storage.files.size).toBe(0);
  });

  it("sets phone pictures only on the business's own banners, for its owner", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    session.userId = a.userId;
    const added = await uploadStoreBannerAction(a.slug, bannerForm());
    if (!added.ok) throw new Error(added.error);
    const path = added.banners.slides[0]!.path;
    const notFound = { ok: false, error: "This banner was not found. Reload the page." };

    expect(
      await uploadStoreBannerPhoneAction(
        a.slug,
        `${a.businessId}/${crypto.randomUUID()}.webp`,
        bannerForm(),
      ),
    ).toEqual(notFound);
    session.userId = await addMember(a.businessId, "staff");
    expect(await uploadStoreBannerPhoneAction(a.slug, path, bannerForm())).toEqual(ownerOnly);
    expect(await removeStoreBannerPhoneAction(a.slug, path)).toEqual(ownerOnly);
    session.userId = b.userId;
    expect(await uploadStoreBannerPhoneAction(a.slug, path, bannerForm())).toEqual(ownerOnly);
    expect(await uploadStoreBannerPhoneAction(b.slug, path, bannerForm())).toEqual(notFound);
    expect(await removeStoreBannerPhoneAction(b.slug, path)).toEqual(notFound);
    expect(storage.files).toEqual(new Set([path]));
    const stored = (await getStorefrontSettings(a.businessId, a.userId)).settings.banners;
    expect(stored.slides[0]!.phonePath).toBe("");
  });

  it("requires a signed-in user", async () => {
    await expect(uploadStoreBannerAction("any", bannerForm())).rejects.toThrow("redirect:/sign-in");
  });
});

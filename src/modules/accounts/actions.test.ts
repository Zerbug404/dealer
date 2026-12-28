import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hitRateLimit, rateLimitKey, rateLimits } from "@/lib/rate-limit";
import { logoUrl } from "@/lib/storage";
import {
  addMember,
  admin,
  createBusiness as createTestBusiness,
  createUser,
  inviteSeller,
} from "@/test/tenancy";
import {
  checkSlugAction,
  createBusinessAction,
  createBuyingBusinessAction,
  removeLogoAction,
  startSellingAction,
  updateBusinessDetailsAction,
  uploadLogoAction,
} from "./actions";
import { businesses } from "./schema";

// The signed-in user for each test; null means signed out.
const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// Work after the response runs at once here.
vi.mock("next/server", () => ({ after: (work: () => unknown) => work() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
const renamed = vi.hoisted(() => [] as [string, string][]);
vi.mock("./store-opening", () => ({
  sendStoreRenamedEmail: async (store: { name: string }, before: string) =>
    renamed.push([before, store.name]),
}));

// Supabase Storage stand-in: records files and can be told to fail.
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
        list: async (folder: string) => ({
          data: [...storage.files]
            .filter((path) => path.startsWith(`${folder}/`))
            .map((path) => ({ name: path.slice(folder.length + 1) })),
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

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const valid = (slug: string) =>
  form({
    name: "Perera Traders",
    slug,
    whatsapp: "077 123 4567",
    businessType: "importer",
    city: "Colombo",
  });

async function redirectOf(promise: Promise<unknown>) {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason as { digest?: string; message?: string },
  );
  return error?.digest ?? error?.message;
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  cleared.length = 0;
  session.userId = null;
  storage.files.clear();
  storage.failUpload = false;
});

async function invitedUser() {
  const { id } = await createUser();
  await inviteSeller(id);
  return id;
}

describe("createBusinessAction", () => {
  it("sends a signed-out person to sign in and creates nothing", async () => {
    const slug = `out-${randomUUID().slice(0, 8)}`;
    expect(await redirectOf(createBusinessAction({}, valid(slug)))).toBe("redirect:/sign-in");
    const rows = await admin().select().from(businesses).where(eq(businesses.slug, slug));
    expect(rows).toEqual([]);
  });

  it("creates the business and opens its workspace", async () => {
    session.userId = await invitedUser();
    const slug = `new-${randomUUID().slice(0, 8)}`;
    expect(await redirectOf(createBusinessAction({}, valid(slug)))).toContain(`/w/${slug}`);
    const rows = await admin().select().from(businesses).where(eq(businesses.slug, slug));
    expect(rows).toHaveLength(1);
  });

  it("returns to a store page it came from, and nowhere else", async () => {
    session.userId = await invitedUser();
    const back = valid(`back-${randomUUID().slice(0, 8)}`);
    back.set("next", "/s/haction/trade");
    expect(await redirectOf(createBusinessAction({}, back))).toContain("/s/haction/trade");
    await inviteSeller(session.userId);
    const slug = `away-${randomUUID().slice(0, 8)}`;
    const away = valid(slug);
    away.set("next", "https://evil.example/s/x");
    expect(await redirectOf(createBusinessAction({}, away))).toContain(`/w/${slug}`);
  });

  it("returns field errors and keeps the values", async () => {
    session.userId = await invitedUser();
    const state = await createBusinessAction(
      {},
      form({ name: "Shop", slug: "admin", whatsapp: "1" }),
    );
    expect(state.errors).toMatchObject({
      slug: expect.stringMatching(/reserved/),
      whatsapp: expect.any(String),
      businessType: expect.any(String),
      city: expect.any(String),
    });
    expect(state.values?.name).toBe("Shop");
  });

  it("says when the address is taken", async () => {
    session.userId = await invitedUser();
    const other = await createTestBusiness();
    const state = await createBusinessAction({}, valid(other.slug));
    expect(state.errors?.slug).toMatch(/taken/);
  });

  it("tells someone who was not invited, and creates nothing", async () => {
    session.userId = (await createUser()).id;
    const slug = `uninvited-${randomUUID().slice(0, 8)}`;
    const state = await createBusinessAction({}, valid(slug));
    expect(state.formError).toMatch(/by invitation/);
    expect(await admin().select().from(businesses).where(eq(businesses.slug, slug))).toEqual([]);
  });

  it("limits how many businesses one person creates in an hour", async () => {
    session.userId = await invitedUser();
    for (let made = 0; made < 10; made += 1) {
      const slug = `burst-${randomUUID().slice(0, 8)}`;
      expect(await redirectOf(createBusinessAction({}, valid(slug)))).toContain(`/w/${slug}`);
      await inviteSeller(session.userId!);
    }
    const slug = `burst-${randomUUID().slice(0, 8)}`;
    const state = await createBusinessAction({}, valid(slug));
    expect(state.formError).toMatch(/Too many new businesses/);
    expect(await admin().select().from(businesses).where(eq(businesses.slug, slug))).toEqual([]);
    // Someone else is not affected.
    session.userId = await invitedUser();
    const free = `burst-${randomUUID().slice(0, 8)}`;
    expect(await redirectOf(createBusinessAction({}, valid(free)))).toContain(`/w/${free}`);
  });
});

describe("checkSlugAction", () => {
  it("sends a signed-out person to sign in", async () => {
    expect(await redirectOf(checkSlugAction("any-shop"))).toBe("redirect:/sign-in");
  });

  it("reports taken, reserved, invalid and free addresses", async () => {
    session.userId = (await createUser()).id;
    const other = await createTestBusiness();
    expect(await checkSlugAction(other.slug)).toMatchObject({ available: false, message: /taken/ });
    expect(await checkSlugAction("admin")).toMatchObject({ available: false, message: /reserved/ });
    expect(await checkSlugAction(42 as unknown as string)).toMatchObject({ available: false });
    expect(await checkSlugAction(`free-${randomUUID().slice(0, 8)}`)).toMatchObject({
      available: true,
    });
  });

  it("stops answering after too many checks in an hour", async () => {
    session.userId = (await createUser()).id;
    const key = rateLimitKey("check-slug", "user", session.userId);
    for (let hit = 0; hit < rateLimits.checkSlug.max; hit += 1) {
      await hitRateLimit(key, rateLimits.checkSlug);
    }
    expect(await checkSlugAction("any-shop")).toBeNull();
  });
});

describe("updateBusinessDetailsAction", () => {
  const details = (name = "Renamed") =>
    form({ name, businessType: "retailer", city: "Jaffna", whatsapp: "+94 77 123 4567" });

  it("sends a signed-out person to sign in", async () => {
    const a = await createTestBusiness();
    expect(await redirectOf(updateBusinessDetailsAction(a.slug, {}, details()))).toBe(
      "redirect:/sign-in",
    );
  });

  it("saves for an owner", async () => {
    const a = await createTestBusiness();
    session.userId = a.userId;
    expect(await updateBusinessDetailsAction(a.slug, {}, details())).toMatchObject({ saved: true });
    const [row] = await admin().select().from(businesses).where(eq(businesses.id, a.businessId));
    expect(row).toMatchObject({ name: "Renamed", city: "Jaffna" });
  });

  it("tells DEALER when a store that is open gets another name", async () => {
    const open = await createTestBusiness({ name: "Before" });
    renamed.length = 0;
    session.userId = open.userId;
    await updateBusinessDetailsAction(open.slug, {}, details());
    await updateBusinessDetailsAction(open.slug, {}, details());
    for (const name of ["Second", "Third"]) {
      await updateBusinessDetailsAction(open.slug, {}, details(name));
    }
    const fourth = await updateBusinessDetailsAction(open.slug, {}, details("Fourth"));
    expect(fourth.errors?.name).toMatch(/three times today/);
    expect((await updateBusinessDetailsAction(open.slug, {}, details("Third"))).saved).toBe(true);
    const closed = await createTestBusiness({ name: "Before", storeState: "closed" });
    session.userId = closed.userId;
    await updateBusinessDetailsAction(closed.slug, {}, details());
    expect(renamed).toEqual([
      ["Before", "Renamed"],
      ["Renamed", "Second"],
      ["Second", "Third"],
    ]);
  });

  it("refuses staff and other businesses, and changes nothing", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const b = await createTestBusiness({ name: "Business B" });
    session.userId = await addMember(a.businessId, "staff");
    expect((await updateBusinessDetailsAction(a.slug, {}, details())).formError).toMatch(/owner/);
    session.userId = b.userId;
    expect((await updateBusinessDetailsAction(a.slug, {}, details())).formError).toMatch(
      /not found/,
    );
    const [row] = await admin().select().from(businesses).where(eq(businesses.id, a.businessId));
    expect(row?.name).toBe("Business A");
  });

  it("returns field errors", async () => {
    const a = await createTestBusiness();
    session.userId = a.userId;
    const state = await updateBusinessDetailsAction(a.slug, {}, form({ name: "", whatsapp: "1" }));
    expect(Object.keys(state.errors ?? {}).sort()).toEqual([
      "businessType",
      "city",
      "name",
      "whatsapp",
    ]);
  });
});

describe("updateBusinessDetailsAction, protected fields", () => {
  it("ignores fields Settings does not own, and refuses suspended or unknown businesses", async () => {
    const a = await createTestBusiness();
    session.userId = a.userId;
    const data = form({
      name: "Shop",
      businessType: "retailer",
      city: "Jaffna",
      whatsapp: "0771234567",
    });
    data.set("slug", "stolen-link");
    data.set("status", "suspended");
    data.set("nextOrderNo", "999");
    await updateBusinessDetailsAction(a.slug, {}, data);
    const [row] = await admin().select().from(businesses).where(eq(businesses.id, a.businessId));
    expect(row).toMatchObject({ slug: a.slug, status: "active", nextOrderNo: 1n });

    expect((await updateBusinessDetailsAction("no-such-shop", {}, data)).formError).toMatch(
      /not found/,
    );
    await admin()
      .update(businesses)
      .set({ status: "suspended" })
      .where(eq(businesses.id, a.businessId));
    expect((await updateBusinessDetailsAction(a.slug, {}, data)).formError).toMatch(/not found/);
  });
});

const wideLogo = await sharp({
  create: { width: 900, height: 300, channels: 4, background: { r: 8, g: 127, b: 79, alpha: 0.5 } },
})
  .withExif({ IFD0: { Copyright: "secret" } })
  .webp()
  .toBuffer();

describe("logo actions", () => {
  // A wide logo with a camera tag, as a browser that skips our own step could send it.
  const webp = () => new Uint8Array(wideLogo);
  const logoForm = (bytes: Uint8Array<ArrayBuffer>, type = "image/webp") => {
    const data = new FormData();
    data.set("logo", new File([bytes], "logo", { type }));
    return data;
  };
  async function storedLogo(businessId: string) {
    const [row] = await admin().select().from(businesses).where(eq(businesses.id, businessId));
    return row?.logoPath ?? null;
  }

  it("sends a signed-out person to sign in", async () => {
    const a = await createTestBusiness();
    expect(await redirectOf(uploadLogoAction(a.slug, logoForm(webp())))).toBe("redirect:/sign-in");
    expect(await redirectOf(removeLogoAction(a.slug))).toBe("redirect:/sign-in");
    expect(storage.files.size).toBe(0);
  });

  it("uploads, replaces and removes an owner's logo, deleting old files", async () => {
    const a = await createTestBusiness();
    session.userId = a.userId;

    const first = await uploadLogoAction(a.slug, logoForm(webp()));
    expect(first.ok).toBe(true);
    const firstPath = await storedLogo(a.businessId);
    expect(firstPath).toMatch(new RegExp(`^${a.businessId}/[0-9a-f-]{36}\\.webp$`));
    expect([...storage.files]).toEqual([firstPath]);
    expect(cleared).toEqual([]);
    // Whole, transparent, and without the camera tag.
    const stored = await sharp(storage.lastBody!).metadata();
    expect([stored.format, stored.width, stored.height]).toEqual(["webp", 512, 171]);
    expect(stored.hasAlpha).toBe(true);
    expect(stored.exif).toBeUndefined();

    await uploadLogoAction(a.slug, logoForm(webp()));
    const secondPath = await storedLogo(a.businessId);
    expect(secondPath).not.toBe(firstPath);
    expect([...storage.files]).toEqual([secondPath]);
    expect(cleared).toEqual([logoUrl(firstPath)]);

    expect(await removeLogoAction(a.slug)).toEqual({ ok: true, logoUrl: null });
    expect(await storedLogo(a.businessId)).toBe(null);
    expect(storage.files.size).toBe(0);
  });

  it("checks the file's bytes, not its stated type, and its size", async () => {
    const a = await createTestBusiness();
    session.userId = a.userId;
    const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>");
    expect(await uploadLogoAction(a.slug, logoForm(svg, "image/png"))).toEqual({
      ok: false,
      error: "Use a PNG, JPG or WebP image.",
    });
    const broken = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    expect(await uploadLogoAction(a.slug, logoForm(broken))).toEqual({
      ok: false,
      error: "This image could not be read. Try another file.",
    });
    const large = new Uint8Array(2 * 1024 * 1024 + 1);
    large.set(webp());
    expect(await uploadLogoAction(a.slug, logoForm(large))).toEqual({
      ok: false,
      error: "The image must be 2 MB or smaller.",
    });
    expect(await uploadLogoAction(a.slug, new FormData())).toMatchObject({ ok: false });
    expect(storage.files.size).toBe(0);
    expect(await storedLogo(a.businessId)).toBe(null);
  });

  it("refuses staff, people from other businesses and suspended businesses", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const staff = await addMember(a.businessId, "staff");
    const b = await createTestBusiness({ name: "Business B" });
    const refused = { ok: false, error: "Only an owner can change the logo." };

    for (const userId of [staff, b.userId]) {
      session.userId = userId;
      expect(await uploadLogoAction(a.slug, logoForm(webp()))).toEqual(refused);
      expect(await removeLogoAction(a.slug)).toEqual(refused);
    }
    await admin()
      .update(businesses)
      .set({ status: "suspended" })
      .where(eq(businesses.id, a.businessId));
    session.userId = a.userId;
    expect(await uploadLogoAction(a.slug, logoForm(webp()))).toEqual(refused);
    expect(storage.files.size).toBe(0);
  });

  it("clears files left by earlier failed saves", async () => {
    const a = await createTestBusiness();
    session.userId = a.userId;
    const orphan = `${a.businessId}/${randomUUID()}.png`;
    storage.files.add(orphan);
    await uploadLogoAction(a.slug, logoForm(webp()));
    expect([...storage.files]).toEqual([await storedLogo(a.businessId)]);
  });

  it("keeps the current logo when the upload fails", async () => {
    const a = await createTestBusiness();
    session.userId = a.userId;
    await uploadLogoAction(a.slug, logoForm(webp()));
    const before = await storedLogo(a.businessId);
    storage.failUpload = true;
    expect(await uploadLogoAction(a.slug, logoForm(webp()))).toMatchObject({ ok: false });
    expect(await storedLogo(a.businessId)).toBe(before);
    expect([...storage.files]).toEqual([before]);
  });
});

const buying = (values: Record<string, string> = {}) =>
  form({ name: "Kandy Shop", whatsapp: "077 765 4321", city: "Kandy", ...values });

async function newBuyingBusiness() {
  const { id } = await createUser();
  session.userId = id;
  const digest = await redirectOf(createBuyingBusinessAction({}, buying()));
  const slug = /\/w\/(buyer-\w{16})\/purchases/.exec(digest ?? "")?.[1];
  if (!slug) throw new Error(`No buying business: ${digest}`);
  return { userId: id, slug };
}

const stored = async (slug: string) =>
  (await admin().select().from(businesses).where(eq(businesses.slug, slug)))[0];

describe("createBuyingBusinessAction", () => {
  it("needs a sign-in", async () => {
    expect(await redirectOf(createBuyingBusinessAction({}, buying()))).toBe("redirect:/sign-in");
  });

  it("makes a business without a store for anyone, and opens its purchases", async () => {
    const { slug } = await newBuyingBusiness();
    expect(await stored(slug)).toMatchObject({
      name: "Kandy Shop",
      whatsapp: "+94777654321",
      city: "Kandy",
      storeState: "none",
    });
  });

  it("returns to the store the person came from, and to no other site", async () => {
    session.userId = (await createUser()).id;
    const back = await redirectOf(createBuyingBusinessAction({}, buying({ next: "/shop/trade" })));
    expect(back).toContain("/shop/trade");
    const away = await redirectOf(
      createBuyingBusinessAction({}, buying({ next: "//evil.example/trade" })),
    );
    expect(away).toMatch(/\/w\/buyer-/);
  });

  it("says what is missing and keeps what was typed", async () => {
    session.userId = (await createUser()).id;
    const state = await createBuyingBusinessAction({}, buying({ city: " ", whatsapp: "12" }));
    expect(Object.keys(state.errors ?? {}).sort()).toEqual(["city", "whatsapp"]);
    expect(state.values?.name).toBe("Kandy Shop");
  });
});

describe("startSellingAction", () => {
  const store = (slug: string) => form({ slug, businessType: "importer" });
  const newStore = () => `sell-${randomUUID().slice(0, 8)}`;

  it("adds a store for an invited owner, once", async () => {
    const { userId, slug } = await newBuyingBusiness();
    const address = newStore();
    expect((await startSellingAction(slug, {}, store(address))).formError).toMatch(/invitation/);
    await inviteSeller(userId);
    expect((await startSellingAction(slug, {}, store("admin"))).errors?.slug).toMatch(/reserved/);
    expect(await redirectOf(startSellingAction(slug, {}, store(address)))).toContain(
      `/w/${address}`,
    );
    expect(await stored(address)).toMatchObject({ storeState: "closed", businessType: "importer" });
    await inviteSeller(userId);
    expect((await startSellingAction(address, {}, store(newStore()))).formError).toMatch(/once/);
  });

  it("refuses staff, other businesses and a taken link", async () => {
    const { userId, slug } = await newBuyingBusiness();
    const business = (await stored(slug))!;
    const staff = await addMember(business.id, "staff");
    await inviteSeller(staff);
    const stranger = await invitedUser();
    for (const person of [staff, stranger]) {
      session.userId = person;
      expect((await startSellingAction(slug, {}, store(newStore()))).formError).toMatch(/owner/);
    }
    const taken = await createTestBusiness();
    session.userId = userId;
    await inviteSeller(userId);
    expect((await startSellingAction(slug, {}, store(taken.slug))).errors?.slug).toMatch(/taken/);
    expect(await stored(slug)).toMatchObject({ storeState: "none" });
  });
});

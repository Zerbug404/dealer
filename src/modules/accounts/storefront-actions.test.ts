import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { ForbiddenError, NotFoundError, withStore } from "@/lib/tenancy";
import {
  addStoreBanner,
  getStorefrontSettings,
  discardWaitingBanners,
  removeStoreBanner,
  setAskForPricing,
  TooManyBannersError,
} from "./businesses";
import { businesses } from "./schema";
import { getStoreProfile } from "./store";
import { saveAskForPricingAction, saveStorefrontSettingsAction } from "./storefront-actions";

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("redirect:/sign-in");
    return { id: session.userId, email: "person@example.test" };
  },
}));

const valid = {
  accent: "blue",
  announcement: "  Free delivery\nin Colombo ",
  sections: [
    { kind: "new_arrivals", enabled: true },
    { kind: "categories", enabled: false },
    { kind: "featured", enabled: true },
  ],
};

async function storedSettings(businessId: string) {
  const [row] = await admin()
    .select({ settings: businesses.settings })
    .from(businesses)
    .where(eq(businesses.id, businessId));
  return row!.settings;
}

beforeEach(() => {
  session.userId = null;
});

describe("saveStorefrontSettingsAction", () => {
  it("saves an owner's settings, keeps other settings and shows them on the store", async () => {
    const a = await createBusiness();
    await admin()
      .update(businesses)
      .set({ settings: { private: { note: 1 } } })
      .where(eq(businesses.id, a.businessId));
    session.userId = a.userId;
    expect((await getStorefrontSettings(a.businessId, a.userId)).saved).toBe(false);

    expect(await saveStorefrontSettingsAction(a.slug, valid)).toEqual({ ok: true });
    const stored = await storedSettings(a.businessId);
    expect(stored.private).toEqual({ note: 1 });
    expect(stored.storefront).toMatchObject({
      accent: "blue",
      announcement: "Free delivery in Colombo",
    });
    const read = await getStorefrontSettings(a.businessId, a.userId);
    expect(read.saved).toBe(true);
    expect(read.settings.sections.map((section) => section.kind)).toEqual([
      "new_arrivals",
      "categories",
      "featured",
    ]);
    const profile = await withStore(a.slug, getStoreProfile);
    expect(profile?.storefront.accent).toBe("blue");
  });

  it("refuses invalid input", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    for (const input of [
      { ...valid, accent: "neon" },
      { ...valid, announcement: "x".repeat(121) },
      { ...valid, sections: valid.sections.slice(1) },
      { ...valid, sections: [...valid.sections.slice(1), valid.sections[1]] },
      { ...valid, announcement: "Sale\u202Eevil" },
      { ...valid, announcement: "a\u0000b" },
      null,
      "settings",
    ]) {
      expect(await saveStorefrontSettingsAction(a.slug, input)).toMatchObject({ ok: false });
    }
    expect((await storedSettings(a.businessId)).storefront).toBeUndefined();
  });

  it("stores only the known settings, never extra keys", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const result = await saveStorefrontSettingsAction(a.slug, {
      ...valid,
      secret: "x",
      sections: valid.sections.map((section) => ({ ...section, extra: 1 })),
    });
    expect(result).toEqual({ ok: true });
    const stored = (await storedSettings(a.businessId)).storefront as Record<string, unknown>;
    expect(Object.keys(stored).sort()).toEqual([
      "accent",
      "announcement",
      "askForPricing",
      "banners",
      "sections",
    ]);
    for (const section of stored.sections as Record<string, unknown>[]) {
      expect(Object.keys(section).sort()).toEqual(["enabled", "kind"]);
    }
  });

  it("keeps uploaded banners and never stores a banner path it did not upload", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const mine = `${a.businessId}/${crypto.randomUUID()}.webp`;
    const injected = `${a.businessId}/${crypto.randomUUID()}.webp`;
    await addStoreBanner(a.businessId, a.userId, mine);
    // Saving without banners (an older page) keeps them as they are.
    expect(await saveStorefrontSettingsAction(a.slug, valid)).toEqual({ ok: true });
    expect((await getStorefrontSettings(a.businessId, a.userId)).settings.banners).toEqual({
      enabled: false,
      slides: [
        {
          path: mine,
          phonePath: "",
          alt: "",
          link: "",
          label: "",
          waiting: true,
        },
      ],
    });
    expect(
      await saveStorefrontSettingsAction(a.slug, {
        ...valid,
        banners: {
          enabled: true,
          slides: [
            { path: injected, alt: "Injected", link: "", label: "" },
            {
              path: mine,
              alt: "  Summer sale ",
              link: "/s/x/products",
              label: "Shop now",
            },
          ],
        },
      }),
    ).toEqual({ ok: true });
    const { banners } = (await getStorefrontSettings(a.businessId, a.userId)).settings;
    expect(banners).toEqual({
      enabled: true,
      slides: [
        {
          path: mine,
          phonePath: "",
          alt: "Summer sale",
          link: "/s/x/products",
          label: "Shop now",
          waiting: false,
        },
      ],
    });
    // Turning banners off keeps them.
    await saveStorefrontSettingsAction(a.slug, {
      ...valid,
      banners: { ...banners, enabled: false },
    });
    expect(
      (await getStorefrontSettings(a.businessId, a.userId)).settings.banners.slides,
    ).toHaveLength(1);
  });

  it("adds at most 6 banners, removes them, and only for the business's own owner", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    const staff = await addMember(a.businessId, "staff");
    const path = () => `${a.businessId}/${crypto.randomUUID()}.webp`;
    const first = path();
    await addStoreBanner(a.businessId, a.userId, first);
    for (let index = 0; index < 5; index += 1) {
      await addStoreBanner(a.businessId, a.userId, path());
    }
    await expect(addStoreBanner(a.businessId, a.userId, path())).rejects.toThrow(
      TooManyBannersError,
    );
    await expect(addStoreBanner(a.businessId, staff, path())).rejects.toThrow(ForbiddenError);
    await expect(addStoreBanner(a.businessId, b.userId, path())).rejects.toThrow();
    await expect(addStoreBanner(b.businessId, b.userId, path())).rejects.toThrow(NotFoundError);
    await expect(removeStoreBanner(a.businessId, staff, first)).rejects.toThrow(ForbiddenError);
    await expect(removeStoreBanner(b.businessId, b.userId, first)).rejects.toThrow(NotFoundError);
    const left = await removeStoreBanner(a.businessId, a.userId, first);
    expect(left.banners.slides).toHaveLength(5);
    expect(left.removed.path).toBe(first);
    await expect(removeStoreBanner(a.businessId, a.userId, first)).rejects.toThrow(NotFoundError);
  });

  it("discards only banners that still wait for a save, and only the business's own", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    const staff = await addMember(a.businessId, "staff");
    const live = `${a.businessId}/${crypto.randomUUID()}.webp`;
    const fresh = `${a.businessId}/${crypto.randomUUID()}.webp`;
    const banners = await addStoreBanner(a.businessId, a.userId, live);
    session.userId = a.userId;
    await saveStorefrontSettingsAction(a.slug, { ...valid, banners });
    await addStoreBanner(a.businessId, a.userId, fresh);

    await expect(discardWaitingBanners(a.businessId, staff, [fresh])).rejects.toThrow(
      ForbiddenError,
    );
    const other = await discardWaitingBanners(b.businessId, b.userId, [live, fresh]);
    expect(other.removed).toEqual([]);

    // An old tab still thinks the first one waits; buyers see it, so it stays.
    const left = await discardWaitingBanners(a.businessId, a.userId, [live, fresh]);
    expect(left.removed.map((slide) => slide.path)).toEqual([fresh]);
    expect(left.banners.slides.map((slide) => slide.path)).toEqual([live]);
  });

  it("reads settings only for members of the business", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    await expect(getStorefrontSettings(a.businessId, b.userId)).rejects.toThrow();
  });

  it("refuses staff, other businesses and suspended businesses", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    session.userId = await addMember(a.businessId, "staff");
    expect(await saveStorefrontSettingsAction(a.slug, valid)).toEqual({
      ok: false,
      error: "Only an owner can change the storefront.",
    });
    session.userId = b.userId;
    expect(await saveStorefrontSettingsAction(a.slug, valid)).toEqual({
      ok: false,
      error: "This business was not found.",
    });
    session.userId = a.userId;
    await admin()
      .update(businesses)
      .set({ status: "suspended" })
      .where(eq(businesses.id, a.businessId));
    expect(await saveStorefrontSettingsAction(a.slug, valid)).toMatchObject({ ok: false });
    expect((await storedSettings(a.businessId)).storefront).toBeUndefined();
  });

  it("requires a signed-in user", async () => {
    await expect(saveStorefrontSettingsAction("any", valid)).rejects.toThrow("redirect:/sign-in");
  });
});

describe("saveAskForPricingAction", () => {
  const asks = async (slug: string) =>
    (await withStore(slug, getStoreProfile))?.storefront.askForPricing;

  it("is on until the owner turns it off, and does not count as styling the store", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    expect(await asks(a.slug)).toBe(true);
    expect(await saveAskForPricingAction(a.slug, false)).toEqual({ ok: true });
    expect(await asks(a.slug)).toBe(false);
    expect((await getStorefrontSettings(a.businessId, a.userId)).saved).toBe(false);
    expect(await saveAskForPricingAction(a.slug, true)).toEqual({ ok: true });
    expect(await asks(a.slug)).toBe(true);
  });

  it("stays as it is when the store's design or banners are saved, and keeps those", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    await saveAskForPricingAction(a.slug, false);
    await saveStorefrontSettingsAction(a.slug, { ...valid, askForPricing: true });
    await addStoreBanner(a.businessId, a.userId, `${a.businessId}/${crypto.randomUUID()}.webp`);
    expect(await asks(a.slug)).toBe(false);
    await saveAskForPricingAction(a.slug, true);
    const { settings } = await getStorefrontSettings(a.businessId, a.userId);
    expect(settings).toMatchObject({ accent: "blue", askForPricing: true });
    expect(settings.banners.slides).toHaveLength(1);
  });

  it("refuses staff, members of another business, suspended businesses and odd input", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    session.userId = await addMember(a.businessId, "staff");
    expect(await saveAskForPricingAction(a.slug, false)).toEqual({
      ok: false,
      error: "Only an owner can change this.",
    });
    session.userId = b.userId;
    expect(await saveAskForPricingAction(a.slug, false)).toMatchObject({ ok: false });
    await expect(setAskForPricing(a.businessId, b.userId, false)).rejects.toThrow(NotFoundError);
    session.userId = a.userId;
    expect(await saveAskForPricingAction(a.slug, "no" as never)).toMatchObject({ ok: false });
    await admin()
      .update(businesses)
      .set({ status: "suspended" })
      .where(eq(businesses.id, a.businessId));
    expect(await saveAskForPricingAction(a.slug, false)).toMatchObject({ ok: false });
    expect((await storedSettings(a.businessId)).storefront).toBeUndefined();
    session.userId = null;
    await expect(saveAskForPricingAction(a.slug, false)).rejects.toThrow("redirect:/sign-in");
  });
});

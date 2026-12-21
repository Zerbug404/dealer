import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withStore } from "@/lib/tenancy";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { getStorefrontSettings } from "./businesses";
import { businesses } from "./schema";
import { getStoreProfile } from "./store";
import { saveStorefrontSettingsAction } from "./storefront-actions";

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
    expect(Object.keys(stored).sort()).toEqual(["accent", "announcement", "sections"]);
    for (const section of stored.sections as Record<string, unknown>[]) {
      expect(Object.keys(section).sort()).toEqual(["enabled", "kind"]);
    }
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

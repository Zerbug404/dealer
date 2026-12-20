import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMember, admin, createBusiness as createTestBusiness, createUser } from "@/test/tenancy";
import { checkSlugAction, createBusinessAction, updateBusinessDetailsAction } from "./actions";
import { businesses } from "./schema";

// The signed-in user for each test; null means signed out.
const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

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
  session.userId = null;
});

describe("createBusinessAction", () => {
  it("sends a signed-out person to sign in and creates nothing", async () => {
    const slug = `out-${randomUUID().slice(0, 8)}`;
    expect(await redirectOf(createBusinessAction({}, valid(slug)))).toBe("redirect:/sign-in");
    const rows = await admin().select().from(businesses).where(eq(businesses.slug, slug));
    expect(rows).toEqual([]);
  });

  it("creates the business and opens its workspace", async () => {
    session.userId = (await createUser()).id;
    const slug = `new-${randomUUID().slice(0, 8)}`;
    expect(await redirectOf(createBusinessAction({}, valid(slug)))).toContain(`/w/${slug}`);
    const rows = await admin().select().from(businesses).where(eq(businesses.slug, slug));
    expect(rows).toHaveLength(1);
  });

  it("returns field errors and keeps the values", async () => {
    session.userId = (await createUser()).id;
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
    session.userId = (await createUser()).id;
    const other = await createTestBusiness();
    const state = await createBusinessAction({}, valid(other.slug));
    expect(state.errors?.slug).toMatch(/taken/);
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

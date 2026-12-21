import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { createPriceListAction, deletePriceListAction, updatePriceListAction } from "./actions";
import { priceListInput, type PriceListForm } from "./input";
import { hasTradePriceList, listPriceLists } from "./price-lists";
import { priceLists, prices } from "./schema";

// Price Lists page actions (M3 ticket 3), with cross-business and role checks
// (docs/rules/tenancy.md, rule 6).

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("redirect:/sign-in");
    return { id: session.userId, email: "person@example.test" };
  },
}));

const reseller: PriceListForm = {
  name: "  Reseller ",
  label: "Reseller price",
  rule: "entered",
  percentOff: "",
  showRetailStrike: true,
};
const wholesale: PriceListForm = {
  name: "Wholesale",
  label: "",
  rule: "percent",
  percentOff: "12.5 %",
  showRetailStrike: false,
};

async function businessWithRetail() {
  const business = await createBusiness();
  const [retail] = await admin()
    .insert(priceLists)
    .values({ businessId: business.businessId, name: "Retail", label: "Retail", isRetail: true })
    .returning({ id: priceLists.id });
  return { ...business, retailId: retail!.id };
}

async function listsOf(businessId: string) {
  return admin()
    .select({ id: priceLists.id, name: priceLists.name })
    .from(priceLists)
    .where(eq(priceLists.businessId, businessId));
}

async function idOf(businessId: string, name: string) {
  const row = (await listsOf(businessId)).find((list) => list.name === name);
  return row!.id;
}

beforeEach(() => {
  session.userId = null;
});

describe("priceListInput", () => {
  it("tidies text, uses the name as the label when empty and reads the percentage", () => {
    expect(priceListInput.parse(reseller)).toEqual({
      name: "Reseller",
      label: "Reseller price",
      percentOffBp: null,
      showRetailStrike: true,
    });
    expect(priceListInput.parse(wholesale)).toEqual({
      name: "Wholesale",
      label: "Wholesale",
      percentOffBp: 1_250,
      showRetailStrike: false,
    });
  });

  it("refuses empty or long names, Retail, control characters and bad percentages", () => {
    for (const input of [
      { ...reseller, name: "   " },
      { ...reseller, name: "x".repeat(61) },
      { ...reseller, name: "retail" },
      { ...reseller, label: "Trade\u202eprice" },
      { ...wholesale, percentOff: "0" },
      { ...wholesale, percentOff: "100" },
      { ...wholesale, percentOff: "12.345" },
      { ...wholesale, percentOff: "-5" },
    ]) {
      expect(priceListInput.safeParse(input).success).toBe(false);
    }
  });
});

describe("price list actions", () => {
  it("an owner creates, lists, edits and deletes lists; Retail comes first", async () => {
    const a = await businessWithRetail();
    session.userId = a.userId;
    expect(await hasTradePriceList(a.businessId, a.userId)).toBe(false);

    expect(await createPriceListAction(a.slug, wholesale)).toEqual({ ok: true });
    expect(await createPriceListAction(a.slug, reseller)).toEqual({ ok: true });
    expect(await hasTradePriceList(a.businessId, a.userId)).toBe(true);
    const lists = await listPriceLists(a.businessId, a.userId);
    expect(lists.map((list) => [list.name, list.label, list.percentOffBp])).toEqual([
      ["Retail", "Retail", null],
      ["Reseller", "Reseller price", null],
      ["Wholesale", "Wholesale", 1_250],
    ]);
    // Badge colours follow creation order: Wholesale came first.
    expect(lists.map((list) => list.position)).toEqual([0, 1, 0]);

    const wholesaleId = await idOf(a.businessId, "Wholesale");
    expect(
      await updatePriceListAction(a.slug, wholesaleId, {
        ...wholesale,
        name: "Dealer",
        rule: "entered",
        showRetailStrike: true,
      }),
    ).toEqual({ ok: true });
    const [saved] = await admin().select().from(priceLists).where(eq(priceLists.id, wholesaleId));
    expect(saved).toMatchObject({
      name: "Dealer",
      label: "Dealer",
      percentOffBp: null,
      showRetailStrike: true,
    });

    expect(await deletePriceListAction(a.slug, wholesaleId)).toEqual({ ok: true });
    expect((await listsOf(a.businessId)).map((list) => list.name).sort()).toEqual([
      "Reseller",
      "Retail",
    ]);
  });

  it("counts entered prices and deletes them with their list", async () => {
    const a = await businessWithRetail();
    session.userId = a.userId;
    await createPriceListAction(a.slug, reseller);
    const resellerId = await idOf(a.businessId, "Reseller");
    const productId = randomUUID();
    const variantId = randomUUID();
    await admin().execute(
      sql`insert into products (id, business_id, name) values (${productId}, ${a.businessId}, 'Lamp')`,
    );
    await admin().execute(
      sql`insert into product_variants (id, business_id, product_id, sku, retail_price)
          values (${variantId}, ${a.businessId}, ${productId}, 'LMP-1', 450000)`,
    );
    await admin()
      .insert(prices)
      .values({ businessId: a.businessId, priceListId: resellerId, variantId, price: 400_000 });

    const lists = await listPriceLists(a.businessId, a.userId);
    expect(lists.find((list) => list.id === resellerId)?.enteredPrices).toBe(1);
    expect(lists.find((list) => list.isRetail)?.enteredPrices).toBe(0);

    expect(await deletePriceListAction(a.slug, resellerId)).toEqual({ ok: true });
    const left = await admin().select().from(prices).where(eq(prices.variantId, variantId));
    expect(left).toEqual([]);
  });

  it("refuses a duplicate name in any letter case, and allows it in another business", async () => {
    const a = await businessWithRetail();
    const b = await businessWithRetail();
    session.userId = a.userId;
    await createPriceListAction(a.slug, reseller);
    expect(await createPriceListAction(a.slug, { ...reseller, name: "RESELLER" })).toEqual({
      ok: false,
      error: "A price list with this name already exists.",
      field: "name",
    });
    const wholesaleRes = await createPriceListAction(a.slug, wholesale);
    expect(wholesaleRes.ok).toBe(true);
    expect(
      await updatePriceListAction(a.slug, await idOf(a.businessId, "Wholesale"), reseller),
    ).toMatchObject({ ok: false, field: "name" });

    session.userId = b.userId;
    expect(await createPriceListAction(b.slug, reseller)).toEqual({ ok: true });
  });

  it("returns the field of an invalid value", async () => {
    const a = await businessWithRetail();
    session.userId = a.userId;
    expect(await createPriceListAction(a.slug, { ...wholesale, percentOff: "120" })).toEqual({
      ok: false,
      error: "Enter a percentage from 0.01 to 99.99.",
      field: "percentOff",
    });
    expect(await createPriceListAction(a.slug, { ...reseller, name: "" })).toMatchObject({
      ok: false,
      field: "name",
    });
    expect(await createPriceListAction(a.slug, { nonsense: true })).toMatchObject({ ok: false });
    expect(await listsOf(a.businessId)).toHaveLength(1);
  });

  it("stops at the list limit", async () => {
    const a = await businessWithRetail();
    session.userId = a.userId;
    await admin()
      .insert(priceLists)
      .values(
        Array.from({ length: 20 }, (_, n) => ({
          businessId: a.businessId,
          name: `List ${n}`,
          label: `List ${n}`,
        })),
      );
    expect(await createPriceListAction(a.slug, reseller)).toEqual({
      ok: false,
      error: "You can have up to 20 price lists besides Retail.",
    });
  });

  it("never changes or deletes Retail", async () => {
    const a = await businessWithRetail();
    session.userId = a.userId;
    expect(await updatePriceListAction(a.slug, a.retailId, reseller)).toMatchObject({
      ok: false,
      error: "This price list was not found. Reload the page.",
    });
    expect(await deletePriceListAction(a.slug, a.retailId)).toMatchObject({ ok: false });
    const [retail] = await admin().select().from(priceLists).where(eq(priceLists.id, a.retailId));
    expect(retail).toMatchObject({ name: "Retail", label: "Retail", isRetail: true });
  });

  it("staff can read lists but not create, edit or delete them", async () => {
    const a = await businessWithRetail();
    session.userId = a.userId;
    await createPriceListAction(a.slug, reseller);
    const resellerId = await idOf(a.businessId, "Reseller");
    const staff = await addMember(a.businessId, "staff");
    session.userId = staff;

    expect((await listPriceLists(a.businessId, staff)).map((list) => list.name)).toEqual([
      "Retail",
      "Reseller",
    ]);
    const refused = { ok: false, error: "Only an owner can change price lists." };
    expect(await createPriceListAction(a.slug, wholesale)).toEqual(refused);
    expect(await updatePriceListAction(a.slug, resellerId, wholesale)).toEqual(refused);
    expect(await deletePriceListAction(a.slug, resellerId)).toEqual(refused);
    expect((await listsOf(a.businessId)).map((list) => list.name).sort()).toEqual([
      "Reseller",
      "Retail",
    ]);
  });

  it("an owner of business A cannot read, change or delete business B's lists", async () => {
    const a = await businessWithRetail();
    const b = await businessWithRetail();
    session.userId = b.userId;
    await createPriceListAction(b.slug, reseller);
    const bList = await idOf(b.businessId, "Reseller");

    session.userId = a.userId;
    // B's slug: A is not a member.
    expect(await createPriceListAction(b.slug, wholesale)).toEqual({
      ok: false,
      error: "This business was not found.",
    });
    expect(await updatePriceListAction(b.slug, bList, wholesale)).toMatchObject({ ok: false });
    expect(await deletePriceListAction(b.slug, bList)).toMatchObject({ ok: false });
    // A's own slug with B's list id.
    expect(await updatePriceListAction(a.slug, bList, wholesale)).toEqual({
      ok: false,
      error: "This price list was not found. Reload the page.",
    });
    expect(await deletePriceListAction(a.slug, bList)).toMatchObject({ ok: false });
    expect(await deletePriceListAction(a.slug, "not-a-uuid")).toMatchObject({ ok: false });
    // Reading through A's business never returns B's lists.
    expect((await listPriceLists(a.businessId, a.userId)).map((list) => list.id)).toEqual([
      a.retailId,
    ]);
    await expect(listPriceLists(b.businessId, a.userId)).rejects.toThrow();

    const [kept] = await admin().select().from(priceLists).where(eq(priceLists.id, bList));
    expect(kept).toMatchObject({ name: "Reseller", label: "Reseller price" });
    expect(await listsOf(b.businessId)).toHaveLength(2);
  });

  it("asks a signed-out person to sign in", async () => {
    const a = await businessWithRetail();
    await expect(createPriceListAction(a.slug, reseller)).rejects.toThrow("redirect:/sign-in");
  });
});

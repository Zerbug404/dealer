import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMember, admin, createBusiness } from "@/test/tenancy";

// The billing settings action (docs/specs/M5-billing.md, ticket 3): owners of the
// signed-in user's own, active business only.

const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("signed out");
    return { id: session.userId, email: "person@example.test" };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

const save = async (slug: string, input: unknown) =>
  (await import("./settings-actions")).saveBillingSettingsAction(slug, input);

const input = {
  invoiceLabel: "invoice",
  vatEnabled: true,
  vatRate: "18",
  vatNumber: "123456789-7000",
  footer: "Bank: BOC 123",
};

async function billing(businessId: string) {
  const [row] = await admin().execute<{ billing: unknown }>(
    sql`select settings -> 'billing' as billing from businesses where id = ${businessId}`,
  );
  return row!.billing;
}

async function slugOf(businessId: string) {
  const [row] = await admin().execute<{ slug: string }>(
    sql`select slug from businesses where id = ${businessId}`,
  );
  return row!.slug;
}

beforeEach(() => {
  session.userId = null;
});

describe("saveBillingSettingsAction", () => {
  it("saves for the owner and names the field to fix", async () => {
    const a = await createBusiness({ name: "Owner Traders" });
    session.userId = a.userId;
    const slug = await slugOf(a.businessId);
    expect(await save(slug, { ...input, vatNumber: "" })).toMatchObject({
      ok: false,
      field: "vatNumber",
    });
    expect(await save(slug, input)).toEqual({ ok: true });
    expect(await billing(a.businessId)).toEqual({
      invoiceLabel: "invoice",
      vat: { enabled: true, rateBp: 1800, number: "123456789-7000" },
      footer: "Bank: BOC 123",
    });
  });

  it("refuses signed-out users, staff, other businesses and suspended ones", async () => {
    const a = await createBusiness({ name: "Staff Traders" });
    const b = await createBusiness({ name: "Other Traders" });
    const slugA = await slugOf(a.businessId);
    const slugB = await slugOf(b.businessId);
    await expect(save(slugA, input)).rejects.toThrow("signed out");

    session.userId = await addMember(a.businessId, "staff");
    expect(await save(slugA, input)).toEqual({
      ok: false,
      error: "Only an owner can change billing settings.",
    });

    session.userId = a.userId;
    expect(await save(slugB, input)).toEqual({
      ok: false,
      error: "This business was not found.",
    });

    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${a.businessId}`,
    );
    expect(await save(slugA, input)).toEqual({
      ok: false,
      error: "This business was not found.",
    });
    expect(await billing(a.businessId)).toBeNull();
    expect(await billing(b.businessId)).toBeNull();
  });
});

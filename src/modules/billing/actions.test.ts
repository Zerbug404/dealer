import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { order } from "@/test/orders";

// issueBillAction (docs/specs/M5-billing.md, ticket 4): members of the signed-in
// user's own, active business only.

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

const issue = async (slug: unknown, orderId: unknown) =>
  (await import("./actions")).issueBillAction(slug, orderId);

async function slugOf(businessId: string) {
  const [row] = await admin().execute<{ slug: string }>(
    sql`select slug from businesses where id = ${businessId}`,
  );
  return row!.slug;
}

async function billCount(businessId: string) {
  const [row] = await admin().execute<{ count: number }>(
    sql`select count(*)::int as count from bills where business_id = ${businessId}`,
  );
  return row!.count;
}

beforeEach(() => {
  session.userId = null;
});

describe("issueBillAction", () => {
  it("issues for staff once and explains refusals", async () => {
    const a = await createBusiness({ name: "Action Traders" });
    const slug = await slugOf(a.businessId);
    const { id } = await order(a);
    const pending = await order(a, { status: "pending" });
    await expect(issue(slug, id)).rejects.toThrow("signed out");

    session.userId = await addMember(a.businessId, "staff");
    expect(await issue(slug, id)).toEqual({ ok: true, billId: expect.any(String) });
    expect(await issue(slug, id)).toEqual({
      ok: false,
      error: "This order already has a bill. Reload the page.",
    });
    expect(await issue(slug, pending.id)).toMatchObject({ ok: false });
    expect(await issue(slug, "x")).toMatchObject({ ok: false });
    expect(await issue(slug, randomUUID())).toMatchObject({ ok: false });
    expect(await billCount(a.businessId)).toBe(1);
  });

  it("never bills another business's or a suspended business's order", async () => {
    const a = await createBusiness({ name: "Mine" });
    const b = await createBusiness({ name: "Theirs" });
    const theirs = await order(b);
    session.userId = a.userId;
    expect(await issue(await slugOf(b.businessId), theirs.id)).toMatchObject({ ok: false });
    expect(await issue(await slugOf(a.businessId), theirs.id)).toMatchObject({ ok: false });
    expect(await billCount(b.businessId)).toBe(0);

    const mine = await order(a);
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${a.businessId}`,
    );
    expect(await issue(await slugOf(a.businessId), mine.id)).toMatchObject({ ok: false });
    expect(await billCount(a.businessId)).toBe(0);
  });
});

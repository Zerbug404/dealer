import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { order } from "@/test/orders";
import { isoDate } from "@/lib/time";
import { issueBill } from "./bills";
import { listPayments } from "./payments";

// Payment actions (docs/specs/M5-billing.md, ticket 5): members of the signed-in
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

const actions = () => import("./payment-actions");

async function billed(name: string) {
  const business = await createBusiness({ name });
  const placed = await order(business);
  const issued = await issueBill(business.businessId, business.userId, placed.id);
  if (!issued.ok) throw new Error("not issued");
  const [row] = await admin().execute<{ slug: string }>(
    sql`select slug from businesses where id = ${business.businessId}`,
  );
  return { business, slug: row!.slug, orderId: placed.id, billId: issued.id };
}

const payment = (billId: string, amount = "100") => ({
  billId,
  amount,
  method: "cash",
  paidOn: isoDate(new Date(), "Asia/Colombo"),
  reference: "",
});

beforeEach(() => {
  session.userId = null;
});

describe("payment actions", () => {
  it("let staff record, void and mark paid, naming the field to fix", async () => {
    const { business, slug, orderId, billId } = await billed("Staff Pay");
    const { recordPaymentAction, voidPaymentAction, markOrderPaidAction } = await actions();
    await expect(recordPaymentAction(slug, payment(billId))).rejects.toThrow("signed out");

    session.userId = await addMember(business.businessId, "staff");
    expect(await recordPaymentAction(slug, payment(billId, "x"))).toMatchObject({
      ok: false,
      field: "amount",
    });
    const tomorrow = isoDate(new Date(Date.now() + 86_400_000), "Asia/Colombo");
    expect(await recordPaymentAction(slug, { ...payment(billId), paidOn: tomorrow })).toEqual({
      ok: false,
      field: "paidOn",
      error: "Enter a date from 2000 up to today.",
    });
    expect(await recordPaymentAction(slug, payment(billId, "999999999"))).toEqual({
      ok: false,
      field: "amount",
      error: "Enter no more than the balance.",
    });
    expect(await recordPaymentAction(slug, payment(billId))).toEqual({ ok: true });
    const [first] = await listPayments(business.businessId, session.userId, billId);
    expect(await voidPaymentAction(slug, { paymentId: first!.id, reason: "" })).toMatchObject({
      ok: false,
      field: "reason",
    });
    expect(await voidPaymentAction(slug, { paymentId: first!.id, reason: "Wrong bill" })).toEqual({
      ok: true,
    });
    const { getBill } = await import("./bills");
    const bill = (await getBill(business.businessId, session.userId, billId))!;
    expect(await markOrderPaidAction(slug, orderId, "card", bill.total)).toEqual({ ok: true });
    expect(await markOrderPaidAction(slug, orderId, "card", bill.total)).toEqual({
      ok: false,
      error: "This bill is already paid.",
    });
    expect(await markOrderPaidAction(slug, orderId, "crypto", 100)).toMatchObject({
      ok: false,
      field: "method",
    });
  });

  it("never touch another business's bill", async () => {
    const a = await createBusiness({ name: "Mine" });
    const theirs = await billed("Theirs");
    const { recordPaymentAction, markOrderPaidAction } = await actions();
    session.userId = a.userId;
    expect(await recordPaymentAction(theirs.slug, payment(theirs.billId))).toMatchObject({
      ok: false,
    });
    const [mine] = await admin().execute<{ slug: string }>(
      sql`select slug from businesses where id = ${a.businessId}`,
    );
    expect(await recordPaymentAction(mine!.slug, payment(theirs.billId))).toMatchObject({
      ok: false,
      error: "This bill was not found. Reload the page.",
    });
    expect(await markOrderPaidAction(mine!.slug, theirs.orderId, "cash", 100)).toMatchObject({
      ok: false,
    });
    expect(
      await listPayments(theirs.business.businessId, theirs.business.userId, theirs.billId),
    ).toEqual([]);
  });
});

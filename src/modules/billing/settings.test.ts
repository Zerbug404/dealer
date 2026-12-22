import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { defaultBillingSettings, type BillingSettings } from "./billing-settings";
import { getBillingSettings, saveBillingSettings } from "./settings";

const vat: BillingSettings = {
  invoiceLabel: "invoice",
  vat: { enabled: true, rateBp: 1800, number: "123456789-7000" },
  footer: "Bank: BOC 123",
};

describe("billing settings", () => {
  it("start with defaults and save for owners, keeping other settings", async () => {
    const a = await createBusiness({ name: "Lanka Lighting" });
    await admin().execute(sql`update businesses
      set settings = '{"checkout": {"orderPrefix": "LL"}}' where id = ${a.businessId}`);
    expect(await getBillingSettings(a.businessId, a.userId)).toEqual(defaultBillingSettings);
    await saveBillingSettings(a.businessId, a.userId, vat);
    expect(await getBillingSettings(a.businessId, a.userId)).toEqual(vat);
    const [row] = await admin().execute<{ settings: Record<string, unknown> }>(
      sql`select settings from businesses where id = ${a.businessId}`,
    );
    expect(row!.settings.checkout).toEqual({ orderPrefix: "LL" });
    expect(row!.settings.billing).toEqual(vat);
  });

  it("are owner work and stay inside the business", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    const staff = await addMember(a.businessId, "staff");
    await expect(saveBillingSettings(a.businessId, staff, vat)).rejects.toThrow(ForbiddenError);
    expect(await getBillingSettings(a.businessId, staff)).toEqual(defaultBillingSettings);
    await expect(saveBillingSettings(b.businessId, a.userId, vat)).rejects.toThrow(NotFoundError);
    await expect(getBillingSettings(b.businessId, a.userId)).rejects.toThrow(NotFoundError);
    const [row] = await admin().execute<{ billing: unknown }>(
      sql`select settings -> 'billing' as billing from businesses where id = ${b.businessId}`,
    );
    expect(row!.billing).toBeNull();
  });
});

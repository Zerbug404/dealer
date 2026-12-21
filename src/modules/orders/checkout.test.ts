import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { getCheckoutSettings, saveCheckoutSettings } from "./checkout";
import { defaultCheckoutSettings } from "./checkout-settings";

const delivery = {
  ...defaultCheckoutSettings,
  orderPrefix: "LL",
  delivery: true,
  deliveryFee: 350_00,
  freeDeliveryOver: 20_000_00,
};

describe("checkout settings", () => {
  it("start with defaults and save for owners, keeping other settings", async () => {
    const a = await createBusiness({ name: "Lanka Lighting" });
    await admin().execute(sql`update businesses
      set settings = '{"storefront": {"accent": "blue"}}' where id = ${a.businessId}`);
    expect(await getCheckoutSettings(a.businessId, a.userId)).toEqual({
      settings: defaultCheckoutSettings,
      saved: false,
      prefix: "LA",
      businessName: "Lanka Lighting",
    });

    await saveCheckoutSettings(a.businessId, a.userId, delivery);
    expect(await getCheckoutSettings(a.businessId, a.userId)).toMatchObject({
      settings: delivery,
      saved: true,
      prefix: "LL",
    });
    const [row] = await admin().execute<{ settings: Record<string, unknown> }>(
      sql`select settings from businesses where id = ${a.businessId}`,
    );
    expect(row!.settings.storefront).toEqual({ accent: "blue" });
  });

  it("are owner work and stay inside the business", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    const staff = await addMember(a.businessId, "staff");
    await expect(saveCheckoutSettings(a.businessId, staff, delivery)).rejects.toThrow(
      ForbiddenError,
    );
    // Staff can read them (checkout uses them for every member's orders).
    expect((await getCheckoutSettings(a.businessId, staff)).saved).toBe(false);
    await expect(saveCheckoutSettings(b.businessId, a.userId, delivery)).rejects.toThrow(
      NotFoundError,
    );
    await expect(getCheckoutSettings(b.businessId, a.userId)).rejects.toThrow(NotFoundError);
    const [row] = await admin().execute<{ checkout: unknown }>(
      sql`select settings -> 'checkout' as checkout from businesses where id = ${b.businessId}`,
    );
    expect(row!.checkout).toBeNull();
  });
});

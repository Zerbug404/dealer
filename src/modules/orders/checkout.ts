import { sql } from "drizzle-orm";
import type { StoreContext } from "@/lib/tenancy";
import { getSettingsSection, saveSettingsSection } from "@/modules/accounts/businesses";
import { effectivePrefix, readCheckoutSettings, type CheckoutSettings } from "./checkout-settings";

// Checkout settings, stored by accounts in businesses.settings.checkout.

/** The business's checkout settings with defaults, the prefix orders get, and whether they were saved. */
export async function getCheckoutSettings(businessId: string, userId: string) {
  const { value, saved, businessName } = await getSettingsSection(businessId, userId, "checkout");
  const settings = readCheckoutSettings(value);
  return { settings, saved, prefix: effectivePrefix(settings, businessName), businessName };
}

/** Saves validated checkout settings. Owners only. */
export function saveCheckoutSettings(
  businessId: string,
  userId: string,
  settings: CheckoutSettings,
) {
  return saveSettingsSection(businessId, userId, "checkout", settings);
}

/** How a store takes orders, as its cart and checkout pages show it. */
export type StoreCheckout = {
  pickup: boolean;
  delivery: boolean;
  /** Delivery fee in cents. */
  deliveryFee: number;
  /** Orders of this subtotal or more are delivered free; null when never. */
  freeDeliveryOver: number | null;
  /** The WhatsApp message buyers send; null for the default. */
  messageTemplate: string | null;
};

/** The current store's pickup and delivery options. Runs inside withStore. */
export async function getStoreCheckout({ tx }: StoreContext): Promise<StoreCheckout> {
  const [row] = await tx.execute<{
    pickup: boolean;
    delivery: boolean;
    delivery_fee: string | number;
    free_delivery_over: string | number | null;
    message_template: string | null;
  }>(sql`select pickup, delivery, delivery_fee, free_delivery_over, message_template
         from app.store_checkout()`);
  if (!row) {
    return {
      pickup: true,
      delivery: false,
      deliveryFee: 0,
      freeDeliveryOver: null,
      messageTemplate: null,
    };
  }
  return {
    pickup: row.pickup,
    delivery: row.delivery,
    deliveryFee: Number(row.delivery_fee),
    freeDeliveryOver: row.free_delivery_over === null ? null : Number(row.free_delivery_over),
    messageTemplate: row.message_template,
  };
}

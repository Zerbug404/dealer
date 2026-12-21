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

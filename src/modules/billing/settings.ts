import { getSettingsSection, saveSettingsSection } from "@/modules/accounts/businesses";
import { readBillingSettings, type BillingSettings } from "./billing-settings";

/** The business's billing settings, with defaults for anything never saved. Members. */
export async function getBillingSettings(businessId: string, userId: string) {
  const { value } = await getSettingsSection(businessId, userId, "billing");
  return readBillingSettings(value);
}

/** Saves validated billing settings. Owners only. */
export function saveBillingSettings(businessId: string, userId: string, settings: BillingSettings) {
  return saveSettingsSection(businessId, userId, "billing", settings);
}

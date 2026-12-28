import { logoUrl } from "@/lib/storage";
import { typeInCity } from "@/modules/accounts/business-types";
import type { StoreSummary } from "@/modules/storefront/queries";
import { deliveryLabel, hasCategoryColumn, productCountLabel } from "@/modules/storefront/rules";
import type { HeaderStore } from "./store-header";

/** The parts of a store its header shows. */
export function headerStore(store: StoreSummary): HeaderStore {
  return {
    slug: store.slug,
    name: store.name,
    logo: logoUrl(store.logoPath),
    about: typeInCity(store.businessType, store.city),
    products: productCountLabel(store.productCount),
    city: store.city,
    pickup: store.checkout.pickup,
    delivery: deliveryLabel(store.checkout),
    categoriesTab: !(
      hasCategoryColumn(store.categories.length) &&
      store.storefront.sections.some(({ kind, enabled }) => kind === "categories" && enabled)
    ),
  };
}

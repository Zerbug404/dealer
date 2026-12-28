import { Tags } from "lucide-react";
import Link from "next/link";
import { storePath } from "@/lib/store-path";
import { loadBuying, loadStoreBuyer } from "@/modules/storefront/buyer";
import type { StoreSummary } from "@/modules/storefront/queries";
import { buttonClasses } from "@/ui/button";
import { AccountLink } from "./account-link";

/** The bar's account: who the visitor buys as, or signing in. Read for this person only. */
export async function StoreAccount({ store }: { store: StoreSummary }) {
  const buying = await loadBuying(store.id);
  return (
    <AccountLink
      signedIn={buying !== null}
      buyingAs={buying && !buying.ownStore ? (buying.buyer?.name ?? null) : null}
    />
  );
}

/**
 * The way to a store's trade prices, beside its WhatsApp button. An approved buyer reads
 * which prices they see. Only for stores with a price list besides Retail.
 */
export async function StorePricing({ store }: { store: StoreSummary }) {
  const buyer = await loadStoreBuyer(store.slug, store.id);
  return <PricingLink slug={store.slug} label={buyer ? `You see: ${buyer.label}` : undefined} />;
}

export function PricingLink({ slug, label }: { slug: string; label?: string }) {
  return (
    <Link
      href={storePath(slug, "/trade")}
      className={buttonClasses({ variant: "secondary", className: "min-h-touch grow sm:grow-0" })}
    >
      <Tags aria-hidden strokeWidth={1.5} />
      {label ?? "Trade prices"}
    </Link>
  );
}

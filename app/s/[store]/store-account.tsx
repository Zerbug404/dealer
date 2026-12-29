import { Tags } from "lucide-react";
import Link from "next/link";
import { storePath } from "@/lib/store-path";
import { loadBuying, loadPricingOffer, loadStoreBuyer } from "@/modules/storefront/buyer";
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
 * The way to a store's business pricing, beside its WhatsApp button: an invitation, a request
 * that waits, or which prices an approved buyer sees. Nothing when the store does not ask.
 */
export async function StorePricing({ store }: { store: StoreSummary }) {
  const [offer, buyer] = await Promise.all([
    loadPricingOffer(store),
    loadStoreBuyer(store.slug, store.id),
  ]);
  if (buyer) return <PricingLink slug={store.slug} label={`You see: ${buyer.label}`} />;
  if (!offer) return null;
  return (
    <PricingLink
      slug={store.slug}
      label={offer === "requested" ? "Pricing requested" : undefined}
    />
  );
}

export function PricingLink({ slug, label }: { slug: string; label?: string }) {
  return (
    <Link
      href={storePath(slug, "/trade")}
      className={buttonClasses({
        variant: "secondary",
        className: "min-h-touch grow max-sm:px-3 sm:grow-0",
      })}
    >
      <Tags aria-hidden strokeWidth={1.5} />
      {label ?? "Business pricing"}
    </Link>
  );
}

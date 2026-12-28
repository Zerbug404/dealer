import { MapPin, Package, UserRound } from "lucide-react";
import Link from "next/link";
import { logoUrl } from "@/lib/storage";
import { businessTypeLabels } from "@/modules/accounts/business-types";
import { productCountLabel, storeGreeting, whatsappChatLink } from "@/modules/storefront/rules";
import type { StoreSummary } from "@/modules/storefront/queries";
import { Avatar } from "@/ui/avatar";
import { buttonClasses } from "@/ui/button";
import { WhatsAppMark } from "@/ui/whatsapp-mark";
import { CartButton } from "./cart-button";
import { StoreNav } from "./store-nav";

/** Opens a chat with the store in WhatsApp, with a short greeting filled in. */
export function ContactOnWhatsApp({
  store,
  className,
}: {
  store: StoreSummary;
  className?: string;
}) {
  const href = whatsappChatLink(store.whatsapp, storeGreeting(store.name));
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={buttonClasses({ variant: "secondary", className })}
    >
      <WhatsAppMark className="text-accent" />
      Contact on WhatsApp
    </a>
  );
}

export function StoreHeader({ store }: { store: StoreSummary }) {
  return (
    <header className="border-b border-border bg-surface">
      <div className="mx-auto flex w-full max-w-content flex-col gap-4 px-4 py-5 sm:flex-row sm:items-center sm:gap-6 lg:px-6 lg:py-6">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <Avatar name={store.name} src={logoUrl(store.logoPath)} shape="square" size="xl" />
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="text-title-sm font-semibold text-text sm:text-value">{store.name}</h1>
            <p className="text-body text-text-secondary">
              {businessTypeLabels[store.businessType]}
            </p>
            <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-text-secondary">
              <li className="flex items-center gap-1">
                <MapPin aria-hidden className="size-5" strokeWidth={1.5} />
                {store.city}
              </li>
              <li className="flex items-center gap-1 tabular-nums">
                <Package aria-hidden className="size-5" strokeWidth={1.5} />
                {productCountLabel(store.productCount)}
              </li>
            </ul>
          </div>
        </div>
        <div className="flex gap-2">
          <ContactOnWhatsApp store={store} className="min-w-0 flex-1 sm:flex-none" />
          <CartButton />
          {/* The bottom bar's Account, for screens without that bar. The same for everyone, so
              store pages don't depend on who is looking. */}
          <div className="hidden lg:block">
            <Link
              href="/w"
              prefetch={false}
              className={buttonClasses({ variant: "ghost", size: "lg" })}
            >
              <UserRound aria-hidden strokeWidth={1.5} />
              Account
            </Link>
          </div>
        </div>
      </div>
      <StoreNav slug={store.slug} offersTrade={store.offersTrade} />
    </header>
  );
}

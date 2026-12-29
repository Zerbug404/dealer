"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { publicStorePath, storePath } from "@/lib/store-path";
import { storeGreeting, whatsappChatLink } from "@/modules/storefront/rules";
import { Avatar } from "@/ui/avatar";
import { Logo } from "@/ui/logo";
import { WhatsAppMark } from "@/ui/whatsapp-mark";
import { CompactFooter, DealerLink, link, promise, row, wrap } from "../../compact-footer";

export type FooterStore = {
  slug: string;
  name: string;
  logo: string | null;
  about: string;
  whatsapp: string;
};

/** The store first, then DEALER in its own colours. Checkout keeps a compact version. */
export function StoreFooter({
  store,
  year,
}: {
  store: FooterStore;
  /** The current year, worked out on the server. */
  year: ReactNode;
}) {
  const checkout = publicStorePath(usePathname()).startsWith(storePath(store.slug, "/checkout"));
  if (checkout) {
    return <CompactFooter store={store.name} year={year} />;
  }
  const chat = whatsappChatLink(store.whatsapp, storeGreeting(store.name));
  return (
    <footer className="border-t border-border bg-surface">
      <div
        className={cn(
          wrap,
          "flex flex-col gap-3 pt-5 pb-4 text-text md:flex-row md:items-center md:justify-between md:gap-6",
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="flex">
            <Avatar name={store.name} src={store.logo} shape="square" />
          </span>
          <div className="min-w-0">
            <p className="text-body-lg font-semibold wrap-anywhere">{store.name}</p>
            <p className="text-body wrap-anywhere text-text-secondary">{store.about}</p>
          </div>
        </div>
        <nav aria-label="Store information" className={cn(row, "md:shrink-0")}>
          <Link href={storePath(store.slug, "/products")} className={link}>
            Products
          </Link>
          <Link href={storePath(store.slug, "/categories")} className={link}>
            Categories
          </Link>
          <Link href={storePath(store.slug, "/about")} className={link}>
            About and delivery
          </Link>
          {chat ? (
            <a href={chat} target="_blank" rel="noopener noreferrer" className={link}>
              <WhatsAppMark className="size-4 shrink-0 text-brand-600" />
              WhatsApp
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          ) : null}
        </nav>
      </div>
      <div className="border-t border-site-line bg-site-mist text-site-ink">
        <div className={cn(wrap, "flex flex-col gap-4 pt-5 pb-6")}>
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between md:gap-5">
            <div>
              <Logo height="h-6" className="text-site-logo-ink" />
              <p className="mt-3 text-title-sm font-semibold">{promise}</p>
              <p className="mt-1 max-w-lg text-body wrap-anywhere text-site-text">
                {store.name} runs this store on DEALER. Orders, prices and delivery are between you
                and the store.
              </p>
            </div>
            <nav aria-label="DEALER" className={cn(row, "md:shrink-0")}>
              <DealerLink href="/">About DEALER</DealerLink>
              <DealerLink href="/terms">Terms</DealerLink>
              <DealerLink href="/privacy">Privacy</DealerLink>
            </nav>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-site-line pt-3 text-small text-site-text">
            <p>© {year} DEALER</p>
            <p>A product of HACTION Business Solutions</p>
          </div>
        </div>
      </div>
    </footer>
  );
}

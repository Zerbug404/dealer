"use client";

import { Store, Truck } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, type ReactNode, type RefObject } from "react";
import { publicStorePath, storePath } from "@/lib/store-path";
import { Avatar } from "@/ui/avatar";
import { CheckoutBar, StoreBar, useStoreTrail } from "./store-bar";
import { StoreNav } from "./store-nav";

/** What the header shows of a store. Nothing about the person looking. */
export type HeaderStore = {
  slug: string;
  name: string;
  logo: string | null;
  /** "Wholesaler in Colombo". */
  about: string;
  /** "1,580 products". */
  products: string;
  city: string;
  pickup: boolean;
  /** "Delivery Rs 350", or null when the store does not deliver. */
  delivery: string | null;
  /** The Categories tab, for stores without a category column. */
  categoriesTab: boolean;
};

function Facts({ store }: { store: HeaderStore }) {
  const icon = "size-5 shrink-0";
  return (
    <ul className="ml-auto hidden flex-wrap items-center gap-x-4 gap-y-1 text-small text-text-secondary tabular-nums lg:flex">
      {store.pickup ? (
        <li className="flex items-center gap-1.5">
          <Store aria-hidden className={icon} strokeWidth={1.5} />
          Pickup in {store.city}
        </li>
      ) : null}
      {store.delivery ? (
        <li className="flex items-center gap-1.5">
          <Truck aria-hidden className={icon} strokeWidth={1.5} />
          {store.delivery}
        </li>
      ) : null}
    </ul>
  );
}

/** The store's name, contact and delivery facts, on its home and About pages. */
export function StoreIdentity({
  store,
  mark,
  actions,
  preview = false,
}: {
  store: HeaderStore;
  mark?: RefObject<HTMLSpanElement | null>;
  actions: ReactNode;
  /** Drawn in the seller's workspace, as the store's home. */
  preview?: boolean;
}) {
  return (
    <section aria-label="About this store" className="border-b border-border bg-surface">
      <div className="mx-auto w-full max-w-content px-4 pt-3 pb-3 lg:px-6 lg:pt-3.5 lg:pb-0">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
          <div className="relative flex min-w-0 flex-1 items-center gap-3 max-xs:flex-col max-xs:items-start">
            <span ref={mark} aria-hidden className="flex">
              <Avatar name={store.name} src={store.logo} shape="square" size="store" />
            </span>
            <div className="min-w-0">
              <h1 className="text-title-sm font-semibold break-words text-text sm:text-value">
                {/* Phones have no tabs: the whole block opens the About page. */}
                <Link
                  href={storePath(store.slug, "/about")}
                  className="outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent"
                >
                  {store.name}
                </Link>
              </h1>
              <p className="hidden text-body text-text-secondary tabular-nums lg:block">
                {store.about} · {store.products}
              </p>
              <div className="text-small text-text-secondary tabular-nums lg:hidden">
                <p>
                  {store.about}
                  {store.pickup ? " · Pickup available" : ""}
                </p>
                {store.delivery ? <p>{store.delivery}</p> : null}
              </div>
            </div>
          </div>
          {/* With large text the buttons go under each other instead of past the screen. */}
          <div className="flex flex-wrap gap-2">{actions}</div>
        </div>
        <div className="flex items-center gap-6">
          <StoreNav slug={store.slug} categories={store.categoriesTab} home={preview} />
          <Facts store={store} />
        </div>
      </div>
    </section>
  );
}

/** The same on the other pages, in one row. Phones leave it out: the bar has the logo. */
function StoreRow({
  store,
  mark,
}: {
  store: HeaderStore;
  mark: RefObject<HTMLSpanElement | null>;
}) {
  return (
    <>
      <h1 className="sr-only lg:hidden">{store.name}</h1>
      <div className="hidden border-b border-border bg-surface lg:block">
        <div className="mx-auto flex min-h-14 w-full max-w-content items-end gap-6 px-6">
          <h1 className="min-w-0 self-center text-body-lg font-semibold text-text">
            <Link
              href={storePath(store.slug)}
              className="flex min-h-touch items-center gap-2.5 rounded-md"
            >
              <span ref={mark} aria-hidden className="flex">
                <Avatar name={store.name} src={store.logo} shape="square" />
              </span>
              <span className="truncate">{store.name}</span>
            </Link>
          </h1>
          <StoreNav slug={store.slug} categories={store.categoriesTab} />
          <div className="ml-auto flex shrink-0 items-center self-center">
            <Facts store={store} />
          </div>
        </div>
      </div>
    </>
  );
}

export function StoreHeader({
  store,
  account,
  actions,
}: {
  store: HeaderStore;
  account: ReactNode;
  actions: ReactNode;
}) {
  const pathname = publicStorePath(usePathname());
  const mark = useRef<HTMLSpanElement>(null);
  const trail = useStoreTrail();
  const base = storePath(store.slug);
  if (pathname.startsWith(`${base}/checkout`)) return <CheckoutBar store={store} trail={trail} />;
  const home = pathname === base || pathname.startsWith(`${base}/about`);
  return (
    <>
      <StoreBar store={store} mark={mark} home={home} trail={trail} account={account} />
      {home ? (
        <StoreIdentity store={store} mark={mark} actions={actions} />
      ) : (
        <StoreRow store={store} mark={mark} />
      )}
    </>
  );
}

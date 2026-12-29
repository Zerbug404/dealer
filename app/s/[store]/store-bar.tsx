"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { cn } from "@/lib/cn";
import { storePath } from "@/lib/store-path";
import { Avatar } from "@/ui/avatar";
import { Logo } from "@/ui/logo";
import { LayeredSymbol } from "@/ui/symbol";
import { CartButton } from "./cart-button";
import { onReviewEntry } from "./checkout-draft";
import { StoreSearch } from "./store-search";

/** The DEALER symbol, where a phone's bar has no room for the word. */
function DealerSymbol({ className }: { className?: string }) {
  return (
    <span role="img" aria-label="DEALER" className={cn("shrink-0", className)}>
      <LayeredSymbol
        className="h-6.5 w-auto text-site-logo-ink"
        layerClassNames={["fill-current", "fill-current", "fill-current"]}
      />
    </span>
  );
}

const frame = "sticky top-0 z-30 border-b border-border bg-surface max-xs:static";
const row = "relative mx-auto flex w-full max-w-content items-center gap-2.5 px-4 py-2 lg:px-6";

/**
 * The pages seen since the visitor arrived. Kept by the header, which stays while pages change,
 * so every Back link knows whether the page before this one was in the store.
 */
export function useStoreTrail(): RefObject<string[]> {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const address = search ? `${pathname}?${search}` : pathname;
  const trail = useRef<string[]>([]);
  // Only the browser's own Back and Forward shorten the trail; a link to an earlier page is a step on.
  const moved = useRef(false);
  useEffect(() => {
    const note = () => {
      // Back from checkout's review to its details stays on the same page.
      const { pathname, search } = window.location;
      moved.current = pathname + search !== trail.current.at(-1);
    };
    window.addEventListener("popstate", note);
    return () => window.removeEventListener("popstate", note);
  }, []);
  useEffect(() => {
    const pages = trail.current;
    const back = moved.current ? pages.lastIndexOf(address, -2) : -1;
    moved.current = false;
    if (pages.at(-1) === address) return;
    if (back >= 0) pages.length = back + 1;
    else pages.push(address);
  }, [address]);
  return trail;
}

/** Back within the store. A visitor who arrived on this page goes to `fallback` instead. */
function BackLink({ fallback, trail }: { fallback: string; trail: RefObject<string[]> }) {
  const router = useRouter();
  return (
    <Link
      href={fallback}
      aria-label="Back"
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey) return;
        if (trail.current.length < 2 && !onReviewEntry()) return;
        event.preventDefault();
        router.back();
      }}
      className="-mr-2 -ml-3 flex size-touch shrink-0 items-center justify-center rounded-md hover:bg-muted"
    >
      <ArrowLeft aria-hidden className="size-5.5" strokeWidth={1.5} />
    </Link>
  );
}

/** Slack at the switching point, in px, so the logos never flicker there. */
const slack = 24;

/** True once the store's own logo has scrolled out of sight behind the bar. */
function useStoreLogoGone(
  bar: RefObject<HTMLElement | null>,
  mark: RefObject<HTMLElement | null>,
  pathname: string,
) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const update = () => {
      const logo = mark.current;
      if (!bar.current || !logo?.offsetParent) return;
      const left = logo.getBoundingClientRect().bottom - bar.current.offsetHeight;
      setGone((was) => (was ? left < slack : left < 0));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [bar, mark, pathname]);
  return gone;
}

type BarStore = { slug: string; name: string; logo: string | null };

/**
 * The white bar on top of every store page: DEALER's word logo on arrival, and the store's
 * logo in the same place once its own header has scrolled away. Both fade in one spot, so
 * nothing moves. Phones show the store's logo on inner pages at once.
 */
export function StoreBar({
  store,
  mark,
  home,
  trail,
  account,
}: {
  store: BarStore;
  /** The logo in the store's header below the bar. */
  mark: RefObject<HTMLElement | null>;
  /** Pages that show the store's header on phones too. */
  home: boolean;
  trail: RefObject<string[]>;
  account: ReactNode;
}) {
  const bar = useRef<HTMLElement>(null);
  const gone = useStoreLogoGone(bar, mark, usePathname());
  const base = storePath(store.slug);
  const fade = "transition-all duration-200 ease-out";
  const shown = "visible opacity-100";
  const hidden = "invisible opacity-0";
  // What the store's marks do: phones on inner pages always show them.
  const storeMark = gone ? shown : home ? hidden : `${shown} lg:invisible lg:opacity-0`;
  return (
    <header ref={bar} data-store-bar className={frame}>
      <div className={cn(row, "flex-wrap lg:flex-nowrap lg:gap-6")}>
        {home ? null : (
          <div className="lg:hidden">
            <BackLink fallback={base} trail={trail} />
          </div>
        )}
        <div className={cn("relative h-touch shrink-0 lg:w-sidebar", home ? "w-23" : "w-11")}>
          <span
            className={cn(
              "absolute inset-y-0 left-0 items-center text-site-logo-ink",
              home ? "flex" : "hidden lg:flex",
              fade,
              gone ? hidden : shown,
            )}
          >
            <Logo height="h-5 lg:h-7" />
          </span>
          <Link
            href={base}
            title={store.name}
            className={cn(
              "absolute inset-y-0 left-0 flex max-w-full min-w-touch items-center gap-2.5 rounded-md",
              fade,
              storeMark,
            )}
          >
            <span className="sr-only">{`${store.name}, store home`}</span>
            <span aria-hidden className="flex">
              <Avatar name={store.name} src={store.logo} shape="square" />
            </span>
            <span aria-hidden className="hidden min-w-0 lg:block">
              <span className="line-clamp-2 text-body font-semibold break-words text-text">
                {store.name}
              </span>
            </span>
          </Link>
        </div>
        <StoreSearch
          slug={store.slug}
          className={cn(
            "min-w-0 grow basis-32 transition-transform duration-200 ease-out max-xs:order-last max-xs:basis-full lg:max-w-170 lg:translate-x-0",
            // Keeps its size and slides, so the symbol fits without anything being laid out again.
            home && gone ? "-translate-x-13 max-xs:translate-x-0" : null,
          )}
        />
        <DealerSymbol
          className={cn(
            "lg:hidden",
            home ? cn("absolute top-4 right-4", fade, gone ? shown : hidden) : "max-xs:ml-auto",
          )}
        />
        <div className="ml-auto hidden shrink-0 items-center gap-1 lg:flex">
          <span className={cn("mr-3 text-site-logo-ink", fade, gone ? shown : hidden)}>
            <Logo height="h-5" />
          </span>
          {account}
          <CartButton />
        </div>
      </div>
    </header>
  );
}

/** Checkout keeps only the way back and the two names, so nothing distracts from the order. */
export function CheckoutBar({ store, trail }: { store: BarStore; trail: RefObject<string[]> }) {
  const base = storePath(store.slug);
  return (
    <header data-store-bar className={frame}>
      <div className={cn(row, "min-h-15 lg:min-h-16 lg:gap-6")}>
        <div className="lg:hidden">
          <BackLink fallback={`${base}/cart`} trail={trail} />
        </div>
        <span className="hidden text-site-logo-ink lg:block">
          <Logo height="h-7" />
        </span>
        <span aria-hidden className="max-xs:hidden lg:hidden">
          <Avatar name={store.name} src={store.logo} shape="square" />
        </span>
        <h1 className="line-clamp-2 min-w-0 flex-1 text-body-lg font-semibold break-words text-text">
          {store.name}
        </h1>
        <DealerSymbol className="lg:hidden" />
        <Link
          href={base}
          className="hidden min-h-touch items-center text-body font-medium text-accent hover:underline lg:inline-flex"
        >
          Back to the store
        </Link>
      </div>
    </header>
  );
}

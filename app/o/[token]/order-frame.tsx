import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { logoUrl } from "@/lib/storage";
import { storePath } from "@/lib/store-path";
import { loadStoreMark } from "@/modules/storefront/queries";
import { Avatar } from "@/ui/avatar";
import { Logo } from "@/ui/logo";
import { DealerSymbol } from "@/ui/symbol";
import { CopyrightYear } from "../../(site)/copyright-year";
import { CompactFooter } from "../../compact-footer";

const bar = "border-b border-border bg-surface print:hidden";
const row =
  "mx-auto flex min-h-15 w-full max-w-content items-center justify-between gap-4 px-4 py-2 lg:min-h-16 lg:px-6";
const name = "flex min-h-touch min-w-0 items-center gap-2.5";

/**
 * The store first, DEALER second, around the buyer's order and bill. Only for an order this
 * visitor may see: every other answer stays without the store's name. A store that buyers can't
 * open shows its initials in place of its logo, and no link.
 */
export async function OrderFrame({
  store,
  children,
}: {
  store: { slug: string; name: string };
  children: ReactNode;
}) {
  const open = await loadStoreMark(store.slug);
  const mark = (
    <>
      <span aria-hidden className="flex">
        <Avatar name={store.name} src={logoUrl(open?.logoPath)} shape="square" />
      </span>
      <span className="line-clamp-2 text-body-lg font-semibold break-words text-text">
        {store.name}
      </span>
    </>
  );
  return (
    <>
      <header data-accent={open?.accent} className={bar}>
        <div className={row}>
          {open ? (
            <Link
              href={storePath(store.slug)}
              referrerPolicy="no-referrer"
              className={cn(name, "rounded-md underline-offset-4 hover:underline")}
            >
              {mark}
            </Link>
          ) : (
            <div className={name}>{mark}</div>
          )}
          <DealerSymbol className="lg:hidden" />
          <span className="hidden text-site-logo-ink lg:block">
            <Logo height="h-6" />
          </span>
        </div>
      </header>
      {children}
      <CompactFooter store={store.name} year={<CopyrightYear />} className="print:hidden" />
    </>
  );
}

/** Keeps the bar's place while the order loads. */
export function OrderBarSpace() {
  return (
    <div aria-hidden className={bar}>
      <div className={row} />
    </div>
  );
}

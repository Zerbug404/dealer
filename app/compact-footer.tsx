import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Logo } from "@/ui/logo";

// Shared with the store's full footer (app/s/[store]/store-footer.tsx).
export const link =
  "inline-flex min-h-touch min-w-touch items-center gap-2 text-body font-medium underline-offset-4 hover:underline";
export const row = "flex flex-wrap gap-x-5";
export const wrap = "mx-auto w-full max-w-content px-4 lg:px-6";
export const promise = "Built for the business behind every business.";

/** DEALER's own pages. A new tab keeps what the buyer was doing in view. */
export function DealerLink({
  href,
  children,
}: {
  href: "/" | "/terms" | "/privacy";
  children: string;
}) {
  return (
    <Link href={href} target="_blank" className={link}>
      {children}
      <span className="sr-only">(opens in a new tab)</span>
    </Link>
  );
}

/** DEALER's short footer, under checkout and the buyer's order and bill pages. */
export function CompactFooter({
  store,
  year,
  className,
}: {
  /** The store's name. */
  store: string;
  /** The current year, worked out on the server. */
  year: ReactNode;
  className?: string;
}) {
  return (
    <footer className={cn("border-t border-border bg-surface text-site-ink", className)}>
      <div className={cn(wrap, "flex flex-wrap items-center justify-between gap-x-4 py-3")}>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          <Logo height="h-5" className="self-start text-site-logo-ink" />
          <p className="text-small font-semibold">{promise}</p>
        </div>
        <nav aria-label="DEALER" className={row}>
          <DealerLink href="/terms">Terms</DealerLink>
          <DealerLink href="/privacy">Privacy</DealerLink>
        </nav>
        <div className="flex basis-full flex-col gap-x-4 pt-2 text-caption text-site-text sm:flex-row sm:justify-between">
          <p className="min-w-0 wrap-anywhere">{store} runs this store on DEALER</p>
          <p>© {year} DEALER, a product of HACTION Business Solutions</p>
        </div>
      </div>
    </footer>
  );
}

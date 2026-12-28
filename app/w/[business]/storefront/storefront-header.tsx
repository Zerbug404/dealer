import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { storePath } from "@/lib/store-path";
import { buttonClasses } from "@/ui/button";
import { TabNav } from "@/ui/tab-nav";

/** The Storefront title, the preview link and the tabs. */
export function StorefrontHeader({
  slug,
  tab,
  children,
}: {
  slug: string;
  tab: "design" | "checkout";
  /** One line on what the tab is for. */
  children: ReactNode;
}) {
  const base = `/w/${slug}`;
  return (
    <>
      <div className="flex max-w-3xl flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-title font-semibold text-text">Storefront</h1>
          <p className="text-body text-text-secondary">{children}</p>
        </div>
        <a
          href={storePath(slug)}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClasses({ variant: "secondary" })}
        >
          <ExternalLink aria-hidden strokeWidth={1.5} />
          Preview store
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </div>
      <TabNav
        label="Storefront pages"
        tabs={[
          { label: "Design", href: `${base}/storefront`, active: tab === "design" },
          // Checkout is older than these tabs and keeps its address.
          { label: "Checkout", href: `${base}/checkout`, active: tab === "checkout" },
        ]}
      />
    </>
  );
}

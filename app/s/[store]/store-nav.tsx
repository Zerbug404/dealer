"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { publicStorePath, storePath } from "@/lib/store-path";

/** Store tabs. Only pages that exist are listed. */
export function StoreNav({ slug, offersTrade }: { slug: string; offersTrade: boolean }) {
  const pathname = publicStorePath(usePathname());
  const list = useRef<HTMLUListElement>(null);
  const base = storePath(slug);
  // On narrow screens the tabs scroll sideways; keep the current one in view.
  useEffect(() => {
    list.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pathname]);
  const items = [
    { href: base, label: "Home", active: pathname === base },
    {
      href: `${base}/products`,
      label: "Products",
      active: pathname.startsWith(`${base}/products`),
    },
    {
      href: `${base}/categories`,
      label: "Categories",
      active: pathname.startsWith(`${base}/categories`),
    },
    {
      href: `${base}/about`,
      label: "About",
      active: pathname.startsWith(`${base}/about`),
    },
    // Only stores with a price list besides Retail offer trade prices.
    ...(offersTrade
      ? [
          {
            href: `${base}/trade`,
            label: "Trade prices",
            active: pathname.startsWith(`${base}/trade`),
          },
        ]
      : []),
  ];
  return (
    <nav aria-label="Store" className="mx-auto w-full max-w-content px-4 lg:px-6">
      <ul ref={list} className="-mb-px no-scrollbar flex gap-6 overflow-x-auto">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={item.active ? "page" : undefined}
              className={cn(
                "inline-flex min-h-touch min-w-touch items-center justify-center border-b-2 text-body-lg font-medium whitespace-nowrap transition-colors focus-visible:-outline-offset-2 sm:text-body",
                item.active
                  ? "border-accent text-accent"
                  : "border-transparent text-text-secondary hover:text-text",
              )}
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

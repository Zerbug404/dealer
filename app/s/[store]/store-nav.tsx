"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { publicStorePath, storePath } from "@/lib/store-path";

/**
 * Store tabs on computers; phones and tablets have the bottom bar. Only pages that exist
 * are listed, and Categories only while no category column shows them already.
 */
export function StoreNav({
  slug,
  categories,
  home = false,
}: {
  slug: string;
  categories: boolean;
  /** Shown as the store's home, whatever the address: the preview in the workspace. */
  home?: boolean;
}) {
  const here = publicStorePath(usePathname());
  const base = storePath(slug);
  const pathname = home ? base : here;
  const items = [
    { href: base, label: "Home", active: pathname === base },
    ...["products", ...(categories ? ["categories"] : []), "about"].map((page) => ({
      href: `${base}/${page}`,
      label: page.charAt(0).toUpperCase() + page.slice(1),
      active: pathname.startsWith(`${base}/${page}`),
    })),
  ];
  return (
    <nav aria-label="Store" className="hidden lg:block">
      <ul className="-mb-px flex gap-7">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={item.active ? "page" : undefined}
              className={cn(
                "inline-flex min-h-12 min-w-touch items-center justify-center border-b-2 text-body font-medium whitespace-nowrap transition-colors focus-visible:-outline-offset-2",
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

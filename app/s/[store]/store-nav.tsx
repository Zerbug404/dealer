"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

/** Store tabs. Only pages that exist are listed. */
export function StoreNav({ slug }: { slug: string }) {
  const pathname = usePathname();
  const base = `/s/${slug}`;
  const items = [
    { href: base, label: "Home", active: pathname.toLowerCase() === base },
    {
      href: `${base}/products`,
      label: "Products",
      active: pathname.toLowerCase().startsWith(`${base}/products`),
    },
    {
      href: `${base}/categories`,
      label: "Categories",
      active: pathname.toLowerCase().startsWith(`${base}/categories`),
    },
    {
      href: `${base}/about`,
      label: "About",
      active: pathname.toLowerCase().startsWith(`${base}/about`),
    },
  ];
  return (
    <nav aria-label="Store" className="mx-auto w-full max-w-content px-4 lg:px-6">
      <ul className="-mb-px flex gap-6">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={item.active ? "page" : undefined}
              className={cn(
                "inline-flex min-h-touch min-w-touch items-center justify-center border-b-2 text-body-lg font-medium transition-colors sm:text-body",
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

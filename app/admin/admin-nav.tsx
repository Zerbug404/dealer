"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

const items = [
  { href: "/admin", label: "Businesses" },
  { href: "/admin/audit", label: "Audit log" },
];
const accessItem = { href: "/admin/access", label: "Admin access" };

/** Only super admins can open the access log, so only they see its link. */
export function AdminNav({ showAccess }: { showAccess: boolean }) {
  const pathname = usePathname();
  const links = showAccess ? [...items, accessItem] : items;
  // Business pages belong to the first link.
  const current = links.slice(1).find(({ href }) => pathname.startsWith(href)) ?? links[0];
  return (
    <nav aria-label="Admin">
      <ul className="flex gap-6">
        {links.map(({ href, label }) => {
          const active = href === current?.href;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex h-touch items-center border-b-2 text-body font-medium",
                  active
                    ? "border-brand-600 text-brand-700"
                    : "border-transparent text-text-secondary hover:text-text",
                )}
              >
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

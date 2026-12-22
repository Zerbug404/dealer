"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

const items = [
  { href: "/admin", label: "Businesses" },
  { href: "/admin/audit", label: "Audit log" },
];

export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin">
      <ul className="flex gap-6">
        {items.map(({ href, label }) => {
          const active = pathname.startsWith("/admin/audit") === (href === "/admin/audit");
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

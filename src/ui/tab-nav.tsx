import Link from "next/link";
import { cn } from "@/lib/cn";

export type TabItem = {
  label: string;
  href: string;
  active: boolean;
  /** Shown after the label, also when 0. */
  count?: number;
};

/** Tabs that are pages: each has its own address, and the current one is filled in. */
export function TabNav({ label, tabs }: { label: string; tabs: TabItem[] }) {
  return (
    <nav aria-label={label}>
      <ul className="flex flex-wrap gap-2">
        {tabs.map((tab) => (
          <li key={tab.href}>
            <Link
              href={tab.href}
              aria-current={tab.active ? "page" : undefined}
              className={cn(
                "inline-flex h-touch items-center gap-2 rounded-md border px-4 text-body font-medium",
                tab.active
                  ? "border-brand-600 bg-brand-50 text-brand-700"
                  : "border-border bg-surface text-text hover:bg-bg",
              )}
            >
              {tab.label}
              {tab.count === undefined ? null : (
                <span
                  className={cn(
                    "tabular-nums",
                    tab.active ? "text-brand-700" : "text-text-secondary",
                  )}
                >
                  {tab.count.toLocaleString("en-US")}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

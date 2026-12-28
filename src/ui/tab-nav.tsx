"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";

export type TabItem = {
  label: string;
  href: string;
  active: boolean;
  /** Shown after the label, also when 0. */
  count?: number;
};

/**
 * Tabs that are pages: each has its own address, and the current one is filled in.
 * They stay on one line. Where they don't fit they scroll sideways, starting at the current one.
 */
export function TabNav({ label, tabs }: { label: string; tabs: TabItem[] }) {
  const list = useRef<HTMLUListElement>(null);
  const current = tabs.find((tab) => tab.active)?.href;
  useEffect(() => {
    const row = list.current;
    const tab = row?.querySelector<HTMLElement>("[aria-current]");
    if (!row || !tab) return;
    // Only the row moves, never the page.
    const box = row.getBoundingClientRect();
    const { left, right, width } = tab.getBoundingClientRect();
    if (right > box.right) row.scrollLeft += right - box.right + width / 2;
    else if (left < box.left) row.scrollLeft -= box.left - left + width / 2;
  }, [current]);
  return (
    <nav aria-label={label}>
      {/* The padding leaves room for the focus ring, which scrolling would cut off. */}
      <ul ref={list} className="-m-1 flex gap-2 overflow-x-auto p-1">
        {tabs.map((tab) => (
          <li key={tab.href} className="shrink-0">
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

"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/** One category in a scrolling row. The open one scrolls itself into view. */
export function CurrentChip({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: ReactNode;
}) {
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const list = link.current?.closest("ul");
    if (!active || !link.current || !list) return;
    // Only sideways: scrollIntoView would move the page as well.
    list.scrollLeft +=
      link.current.getBoundingClientRect().left -
      list.getBoundingClientRect().left -
      (list.clientWidth - link.current.offsetWidth) / 2;
  }, [active]);
  return (
    <Link
      ref={link}
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-flex min-h-touch min-w-touch items-center justify-center rounded-full border px-3.5 text-body font-medium whitespace-nowrap transition-colors",
        active
          ? "border-accent bg-accent-tint text-accent-strong"
          : "border-border-strong bg-surface text-text hover:bg-muted",
      )}
    >
      {children}
    </Link>
  );
}

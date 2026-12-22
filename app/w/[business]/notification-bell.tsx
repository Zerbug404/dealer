"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import type { WaitingItem } from "@/lib/needs-action";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/ui/dropdown-menu";

/** The counts load with the page. Coming back to the tab after this long asks again. */
const staleAfterMs = 60_000;

/** What is waiting on the business, from any workspace page. */
export function NotificationBell({ items }: { items: WaitingItem[] }) {
  const total = items.reduce((sum, item) => sum + item.count, 0);
  const router = useRouter();
  const loadedAt = useRef(0);

  useEffect(() => {
    loadedAt.current = Date.now();
  }, [items]);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - loadedAt.current > staleAfterMs) router.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [router]);

  return (
    <DropdownMenu onOpenChange={(open) => (open ? router.refresh() : null)}>
      <DropdownMenuTrigger
        aria-label={
          total > 0
            ? `Notifications, ${total} waiting`
            : "Notifications. Nothing needs you right now"
        }
        className="relative flex size-touch items-center justify-center rounded-md text-text transition-colors hover:bg-muted"
      >
        <Bell aria-hidden className="size-5" strokeWidth={1.5} />
        {total > 0 ? (
          <span
            aria-hidden
            className="absolute top-0 left-6 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-600 px-1 text-caption font-semibold text-text-on-brand tabular-nums"
          >
            {total > 99 ? "99+" : total}
          </span>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64">
        {items.length > 0 ? (
          <>
            <DropdownMenuLabel>Needs action</DropdownMenuLabel>
            {items.map((item) => (
              <DropdownMenuItem key={item.href} asChild>
                <Link href={item.href}>{item.label}</Link>
              </DropdownMenuItem>
            ))}
          </>
        ) : (
          <p className="px-3 py-3 text-body text-text-secondary">Nothing needs you right now.</p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import type { WaitingItem } from "@/lib/needs-action";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/ui/dropdown-menu";

/** What is waiting on the business, from any workspace page. */
export function NotificationBell({ items }: { items: WaitingItem[] }) {
  const total = items.reduce((sum, item) => sum + item.count, 0);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={total > 0 ? `Notifications, ${total} waiting` : "Notifications, none waiting"}
        className="relative flex size-touch items-center justify-center rounded-md text-text transition-colors hover:bg-muted"
      >
        <Bell aria-hidden className="size-5" strokeWidth={1.5} />
        {total > 0 ? (
          <span
            aria-hidden
            className="absolute top-0 right-0 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-600 px-1 text-caption font-semibold text-text-on-brand tabular-nums"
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

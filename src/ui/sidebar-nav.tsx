import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";

type SidebarNavLinkProps = {
  href: string;
  icon: LucideIcon;
  label: string;
  active?: boolean;
  /** A count in a pill after the label, hidden when 0. */
  count?: number;
  /** What the count means, for screen readers ("3 open requests"). */
  countLabel?: string;
  onNavigate?: () => void;
};

/** One item of the dark workspace sidebar. The active item is filled with brand-600. */
export function SidebarNavLink({
  href,
  icon: Icon,
  label,
  active,
  count = 0,
  countLabel,
  onNavigate,
}: SidebarNavLinkProps) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-touch items-center gap-3 rounded-md px-3 text-body font-medium transition-colors focus-visible:outline-text-on-brand",
        active ? "bg-brand-600 text-text-on-brand" : "text-brand-50 hover:bg-brand-700",
      )}
    >
      <Icon aria-hidden className="size-5 shrink-0" strokeWidth={1.5} />
      <span className="flex-1">{label}</span>
      {count > 0 ? (
        <span
          className={cn(
            "inline-flex h-6 min-w-6 items-center justify-center rounded-full px-2 text-caption font-semibold tabular-nums",
            active ? "bg-surface text-brand-700" : "bg-brand-600 text-text-on-brand",
          )}
        >
          <span aria-hidden>{count > 99 ? "99+" : count}</span>
          <span className="sr-only">{`, ${countLabel ?? count}`}</span>
        </span>
      ) : null}
    </Link>
  );
}

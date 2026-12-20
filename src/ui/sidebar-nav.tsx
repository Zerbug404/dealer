import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";

type SidebarNavLinkProps = {
  href: string;
  icon: LucideIcon;
  label: string;
  active?: boolean;
  onNavigate?: () => void;
};

/** One item of the dark workspace sidebar. The active item is filled with brand-600. */
export function SidebarNavLink({
  href,
  icon: Icon,
  label,
  active,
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
      {label}
    </Link>
  );
}

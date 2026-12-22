import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * Main navigation at the bottom of phone and tablet screens. Place it last in a full
 * height column: it sticks to the bottom and never covers the end of the page.
 */
export function BottomBar({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav
      aria-label={label}
      data-bottom-bar
      className="sticky bottom-0 z-30 border-t border-border bg-surface pb-safe-bottom lg:hidden print:hidden"
    >
      <ul className="mx-auto flex max-w-lg">{children}</ul>
    </nav>
  );
}

const itemClasses = (active?: boolean) =>
  cn(
    "flex h-bottom-bar w-full flex-col items-center justify-center gap-1 text-caption font-medium transition-colors focus-visible:-outline-offset-2",
    active ? "text-accent" : "text-text-secondary hover:text-text",
  );

type ItemProps = { icon: LucideIcon; label: string };

type BottomBarLinkProps = ItemProps & {
  href: string;
  active?: boolean;
  /** A count on the icon, hidden when 0. */
  count?: number;
  /** What the count means, for screen readers ("3 pending orders"). */
  countLabel?: string;
  prefetch?: false;
  /** Store pages use slightly larger icons than the workspace. */
  iconSize?: "md" | "lg";
};

export function BottomBarLink({
  href,
  icon: Icon,
  label,
  active,
  count = 0,
  countLabel,
  prefetch,
  iconSize = "md",
}: BottomBarLinkProps) {
  return (
    <li className="min-w-0 flex-1">
      <Link
        href={href}
        prefetch={prefetch}
        aria-current={active ? "page" : undefined}
        className={itemClasses(active)}
      >
        <span className="relative">
          <Icon
            aria-hidden
            className={iconSize === "lg" ? "size-5.5" : "size-5"}
            strokeWidth={1.5}
          />
          {count > 0 ? (
            <span
              aria-hidden
              className="absolute -top-1 left-3 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-caption font-semibold text-text-on-brand tabular-nums"
            >
              {count > 99 ? "99+" : count}
            </span>
          ) : null}
        </span>
        {/* One text node for screen readers: a hidden span beside the label can read as
            "Orders , 1 pending order". */}
        <span aria-hidden={count > 0 || undefined}>{label}</span>
        {count > 0 ? <span className="sr-only">{`${label}, ${countLabel ?? count}`}</span> : null}
      </Link>
    </li>
  );
}

/**
 * An item that opens something instead of a page. Works as a dialog trigger.
 * `active` marks it when the current page is one of those it leads to.
 */
export function BottomBarButton({
  icon: Icon,
  label,
  active,
  ...props
}: ItemProps & { active?: boolean } & Omit<ComponentProps<"button">, "className" | "children">) {
  return (
    <li className="min-w-0 flex-1">
      <button type="button" {...props} className={itemClasses(active)}>
        <Icon aria-hidden className="size-5" strokeWidth={1.5} />
        <span>{label}</span>
      </button>
    </li>
  );
}

import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useId } from "react";
import { cn } from "@/lib/cn";

export type SidebarItem = {
  href: string;
  icon: LucideIcon;
  label: string;
  active?: boolean;
  /** A count in a pill after the label, hidden when 0. */
  count?: number;
  /** What the count means, for screen readers ("3 open requests"). */
  countLabel?: string;
  /** Opens in a new tab: a page outside this menu, such as the store. */
  newTab?: boolean;
};

export type SidebarGroup = {
  /** Small heading above the items. Left out for items that need none. */
  label?: string;
  items: SidebarItem[];
};

/** One item of a dark sidebar. The active item is filled with brand-600. */
function SidebarNavLink({
  item: { href, icon: Icon, label, active, count = 0, countLabel, newTab },
  onNavigate,
}: {
  item: SidebarItem;
  onNavigate?: () => void;
}) {
  const className = cn(
    "flex min-h-touch items-center gap-3 rounded-md px-3 text-body font-medium transition-colors focus-visible:outline-text-on-brand lg:min-h-10",
    active ? "bg-brand-600 text-text-on-brand" : "text-brand-50 hover:bg-brand-700",
  );
  const contents = (
    <>
      <Icon aria-hidden className="size-5 shrink-0" strokeWidth={1.5} />
      <span className="flex-1">
        {label}
        {newTab ? <span className="sr-only"> (opens in a new tab)</span> : null}
      </span>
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
    </>
  );
  // An email address or another site is not a page of this app.
  if (newTab || !href.startsWith("/")) {
    return (
      <a
        href={href}
        onClick={onNavigate}
        className={className}
        {...(newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      >
        {contents}
      </a>
    );
  }
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={className}
    >
      {contents}
    </Link>
  );
}

function Group({ group, onNavigate }: { group: SidebarGroup; onNavigate?: () => void }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      {group.label ? (
        <p id={id} className="px-3 text-caption font-medium text-brand-50">
          {group.label}
        </p>
      ) : null}
      <ul aria-labelledby={group.label ? id : undefined} className="flex flex-col gap-1">
        {group.items.map((item) => (
          <li key={item.href}>
            <SidebarNavLink item={item} onNavigate={onNavigate} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The menu of a dark sidebar: groups from the top, and setup and help at the bottom.
 * Place it last in a full height column. Each admin area passes its own groups.
 */
export function SidebarNav({
  label,
  groups,
  footer,
  onNavigate,
}: {
  /** Names the menu for screen readers. */
  label: string;
  groups: SidebarGroup[];
  footer: SidebarItem[];
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label={label} className="flex flex-1 flex-col gap-4">
      {groups.map((group, index) => (
        <Group key={group.label ?? index} group={group} onNavigate={onNavigate} />
      ))}
      {footer.length > 0 ? (
        <div className="mt-auto border-t border-brand-700 pt-4">
          <Group group={{ items: footer }} onNavigate={onNavigate} />
        </div>
      ) : null}
    </nav>
  );
}

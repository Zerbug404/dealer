"use client";

import {
  Check,
  ClipboardList,
  ChevronsUpDown,
  House,
  Package,
  Plus,
  ShoppingBag,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import type { Role } from "@/modules/accounts/schema";
import { signOut } from "@/modules/accounts/auth-actions";
import { AppFrame, SidebarColumn } from "@/ui/app-frame";
import { Avatar } from "@/ui/avatar";
import { BottomBarLink } from "@/ui/bottom-bar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/ui/dropdown-menu";
import { SidebarNav } from "@/ui/sidebar-nav";
import { UserMenu, type MenuUser } from "@/ui/user-menu";
import type { WaitingItem } from "@/lib/needs-action";
import { NotificationBell } from "./notification-bell";
import { pendingLabel, workspaceMenu } from "./workspace-menu";
import { WorkspaceSearch } from "./workspace-search";

export type ShellProps = {
  user: MenuUser;
  role: Role;
  business: {
    slug: string;
    name: string;
    subtitle: string;
    logoUrl: string | null;
    /** False for a business that only buys: it has purchases, a team and settings, no store. */
    sells: boolean;
    /** Buyers can use the store. */
    storeOpen: boolean;
  };
  businesses: { slug: string; name: string }[];
  /** Open trade requests, for owners (shown as a count in the sidebar). */
  openTradeRequests?: number;
  /** Pending orders (shown as a count in the sidebar). */
  pendingOrders?: number;
  /** What the notification bell lists. */
  waiting: WaitingItem[];
  /** Where "Help and feedback" writes to. */
  helpEmail: string | null;
  children: ReactNode;
};

const roleLabels: Record<Role, string> = { owner: "Owner", staff: "Staff" };

function BusinessSwitcher({
  business,
  businesses,
  onNavigate,
}: Pick<ShellProps, "business" | "businesses"> & { onNavigate?: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex w-full items-center gap-3 rounded-lg border border-brand-700 p-3 text-left transition-colors hover:bg-brand-700 focus-visible:outline-text-on-brand">
        {/* The visible text names the button, so voice control users can say what they see. */}
        <span aria-hidden className="contents">
          <Avatar name={business.name} src={business.logoUrl} shape="square" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="sr-only">Switch business. Current business: </span>
          <span className="truncate text-body font-semibold text-text-on-brand">
            {business.name}
          </span>
          <span className="truncate text-small text-brand-50">{business.subtitle}</span>
        </span>
        <ChevronsUpDown aria-hidden className="size-5 shrink-0 text-brand-50" strokeWidth={1.5} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuLabel>Your businesses</DropdownMenuLabel>
        {businesses.map((item) => (
          <DropdownMenuItem key={item.slug} asChild>
            <Link href={`/w/${item.slug}`} onClick={onNavigate}>
              <span className="line-clamp-2 min-w-0 flex-1 py-2">{item.name}</span>
              {item.slug === business.slug ? (
                <Check aria-label="Current business" className="text-brand-600" strokeWidth={1.5} />
              ) : null}
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/w/new" onClick={onNavigate}>
            <Plus aria-hidden strokeWidth={1.5} />
            Create a business
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SidebarContents({
  business,
  businesses,
  role,
  openTradeRequests = 0,
  pendingOrders = 0,
  helpEmail,
  onNavigate,
}: Omit<ShellProps, "user" | "waiting" | "children"> & { onNavigate?: () => void }) {
  const pathname = usePathname();
  const menu = workspaceMenu({
    slug: business.slug,
    role,
    sells: business.sells,
    storeOpen: business.storeOpen,
    pathname,
    pendingOrders,
    openTradeRequests,
    helpEmail,
  });
  return (
    <SidebarColumn>
      <BusinessSwitcher business={business} businesses={businesses} onNavigate={onNavigate} />
      <SidebarNav label="Workspace" {...menu} onNavigate={onNavigate} />
    </SidebarColumn>
  );
}

/** The seller's area: its menu, search, notifications and account menu in the shared frame. */
export function WorkspaceShell({
  user,
  role,
  business,
  businesses,
  openTradeRequests,
  pendingOrders = 0,
  waiting,
  helpEmail,
  children,
}: ShellProps) {
  const pathname = usePathname();
  const base = `/w/${business.slug}`;
  const inBar = business.sells
    ? pathname === base ||
      pathname.startsWith(`${base}/products`) ||
      pathname.startsWith(`${base}/orders`)
    : pathname.startsWith(`${base}/purchases`) || pathname.startsWith(`${base}/team`);
  return (
    <AppFrame
      title={business.name}
      inBar={inBar}
      sidebar={(onNavigate) => (
        <SidebarContents
          business={business}
          businesses={businesses}
          role={role}
          openTradeRequests={openTradeRequests}
          pendingOrders={pendingOrders}
          helpEmail={helpEmail}
          onNavigate={onNavigate}
        />
      )}
      topBar={
        <>
          {business.sells ? <WorkspaceSearch slug={business.slug} /> : null}
          <span aria-hidden className="hidden flex-1 lg:block" />
          {business.sells ? <NotificationBell items={waiting} /> : null}
          <UserMenu
            user={user}
            role={roleLabels[role]}
            links={[{ href: "/account/purchases", label: "Your purchases" }]}
            signOut={signOut}
          />
        </>
      }
      bar={
        business.sells ? (
          <>
            <BottomBarLink href={base} icon={House} label="Overview" active={pathname === base} />
            <BottomBarLink
              href={`${base}/products`}
              icon={Package}
              label="Products"
              active={pathname.startsWith(`${base}/products`)}
            />
            <BottomBarLink
              href={`${base}/orders`}
              icon={ClipboardList}
              label="Orders"
              count={pendingOrders}
              countLabel={pendingLabel(pendingOrders)}
              active={pathname.startsWith(`${base}/orders`)}
            />
          </>
        ) : (
          <>
            <BottomBarLink
              href={`${base}/purchases`}
              icon={ShoppingBag}
              label="Purchases"
              active={pathname.startsWith(`${base}/purchases`)}
            />
            <BottomBarLink
              href={`${base}/team`}
              icon={Users}
              label="Team"
              active={pathname.startsWith(`${base}/team`)}
            />
          </>
        )
      }
    >
      {children}
    </AppFrame>
  );
}

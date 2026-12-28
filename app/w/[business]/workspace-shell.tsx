"use client";

import {
  BadgePercent,
  Building2,
  Check,
  ChartColumn,
  ClipboardList,
  ReceiptText,
  ChevronDown,
  ChevronsUpDown,
  Handshake,
  House,
  Menu,
  Package,
  Plus,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Store,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import type { Role } from "@/modules/accounts/schema";
import { signOut } from "@/modules/accounts/auth-actions";
import { Avatar } from "@/ui/avatar";
import { BottomBar, BottomBarButton, BottomBarLink } from "@/ui/bottom-bar";
import { Dialog, DialogTrigger, NavPanelContent } from "@/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/ui/dropdown-menu";
import { Logo } from "@/ui/logo";
import { SidebarNavLink } from "@/ui/sidebar-nav";
import type { WaitingItem } from "@/lib/needs-action";
import { ToastProvider } from "@/ui/toast";
import { NotificationBell } from "./notification-bell";
import { WorkspaceSearch } from "./workspace-search";

export type ShellProps = {
  user: { name: string; email: string | null; avatarUrl: string | null };
  role: Role;
  business: {
    slug: string;
    name: string;
    subtitle: string;
    logoUrl: string | null;
    /** False for a business that only buys: it has purchases, a team and settings, no store. */
    sells: boolean;
  };
  businesses: { slug: string; name: string }[];
  /** Open trade requests, for owners (shown as a count in the sidebar). */
  openTradeRequests?: number;
  /** Pending orders (shown as a count in the sidebar). */
  pendingOrders?: number;
  /** What the notification bell lists. */
  waiting: WaitingItem[];
  children: ReactNode;
};

const roleLabels: Record<Role, string> = { owner: "Owner", staff: "Staff" };

function pendingLabel(count: number): string {
  return count === 1 ? "1 pending order" : `${count.toLocaleString("en-US")} pending orders`;
}

function BusinessSwitcher({
  business,
  businesses,
  onNavigate,
}: Omit<ShellProps, "user" | "role" | "waiting" | "children"> & { onNavigate?: () => void }) {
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
  onNavigate,
}: Omit<ShellProps, "user" | "waiting" | "children"> & { onNavigate?: () => void }) {
  const pathname = usePathname();
  const base = `/w/${business.slug}`;
  return (
    <div className="flex flex-col gap-6 px-4 py-5">
      <span className="flex h-touch items-center px-2 pr-12 text-text-on-brand lg:pr-2">
        <Logo />
      </span>
      <BusinessSwitcher business={business} businesses={businesses} onNavigate={onNavigate} />
      <nav aria-label="Workspace">
        <ul className="flex flex-col gap-1">
          {business.sells ? (
            <>
              <li>
                <SidebarNavLink
                  href={base}
                  icon={House}
                  label="Overview"
                  active={pathname === base}
                  onNavigate={onNavigate}
                />
              </li>
              <li>
                <SidebarNavLink
                  href={`${base}/analytics`}
                  icon={ChartColumn}
                  label="Analytics"
                  active={pathname.startsWith(`${base}/analytics`)}
                  onNavigate={onNavigate}
                />
              </li>
              <li>
                <SidebarNavLink
                  href={`${base}/orders`}
                  icon={ClipboardList}
                  label="Orders"
                  count={pendingOrders}
                  countLabel={pendingLabel(pendingOrders)}
                  active={pathname.startsWith(`${base}/orders`)}
                  onNavigate={onNavigate}
                />
              </li>
              <li>
                <SidebarNavLink
                  href={`${base}/bills`}
                  icon={ReceiptText}
                  label="Bills"
                  active={pathname.startsWith(`${base}/bills`)}
                  onNavigate={onNavigate}
                />
              </li>
              <li>
                <SidebarNavLink
                  href={`${base}/products`}
                  icon={Package}
                  label="Products"
                  active={pathname.startsWith(`${base}/products`)}
                  onNavigate={onNavigate}
                />
              </li>
            </>
          ) : null}
          <li>
            <SidebarNavLink
              href={`${base}/purchases`}
              icon={ShoppingBag}
              label="Purchases"
              active={pathname.startsWith(`${base}/purchases`)}
              onNavigate={onNavigate}
            />
          </li>
          {business.sells && role === "owner" ? (
            <>
              <li>
                <SidebarNavLink
                  href={`${base}/price-lists`}
                  icon={BadgePercent}
                  label="Price lists"
                  active={pathname.startsWith(`${base}/price-lists`)}
                  onNavigate={onNavigate}
                />
              </li>
              <li>
                <SidebarNavLink
                  href={`${base}/trade-requests`}
                  icon={Handshake}
                  label="Trade requests"
                  count={openTradeRequests}
                  countLabel={
                    openTradeRequests === 1
                      ? "1 open request"
                      : `${openTradeRequests} open requests`
                  }
                  active={pathname.startsWith(`${base}/trade-requests`)}
                  onNavigate={onNavigate}
                />
              </li>
              <li>
                <SidebarNavLink
                  href={`${base}/customers`}
                  icon={Building2}
                  label="Customers"
                  active={pathname.startsWith(`${base}/customers`)}
                  onNavigate={onNavigate}
                />
              </li>
              <li>
                <SidebarNavLink
                  href={`${base}/checkout`}
                  icon={ShoppingCart}
                  label="Checkout"
                  active={pathname.startsWith(`${base}/checkout`)}
                  onNavigate={onNavigate}
                />
              </li>
              <li>
                <SidebarNavLink
                  href={`${base}/storefront`}
                  icon={Store}
                  label="Storefront"
                  active={pathname.startsWith(`${base}/storefront`)}
                  onNavigate={onNavigate}
                />
              </li>
            </>
          ) : null}
          <li>
            <SidebarNavLink
              href={`${base}/team`}
              icon={Users}
              label="Team"
              active={pathname.startsWith(`${base}/team`)}
              onNavigate={onNavigate}
            />
          </li>
          {role === "owner" ? (
            <li>
              <SidebarNavLink
                href={`${base}/settings`}
                icon={Settings}
                label="Settings"
                active={pathname.startsWith(`${base}/settings`)}
                onNavigate={onNavigate}
              />
            </li>
          ) : null}
        </ul>
      </nav>
    </div>
  );
}

function UserMenu({ user, role }: Pick<ShellProps, "user" | "role">) {
  const signOutForm = useRef<HTMLFormElement>(null);
  return (
    <>
      <form ref={signOutForm} action={signOut} hidden />
      <DropdownMenu>
        <DropdownMenuTrigger className="flex min-h-touch items-center gap-3 rounded-md px-2 transition-colors hover:bg-muted">
          <span aria-hidden className="contents">
            <Avatar name={user.name} src={user.avatarUrl} size="sm" />
          </span>
          <span className="sr-only">Account menu: </span>
          {/* On phones only the avatar shows; the name and role are still read out. */}
          <span className="sr-only min-w-0 flex-col text-left sm:not-sr-only sm:flex">
            <span className="max-w-48 truncate text-body font-medium text-text">{user.name}</span>
            <span className="text-small text-text-secondary">{roleLabels[role]}</span>
          </span>
          <ChevronDown aria-hidden className="size-5 text-text-secondary" strokeWidth={1.5} />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel className="max-w-64 truncate">{user.email}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href="/account/purchases">Your purchases</Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => signOutForm.current?.requestSubmit()}>
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

/**
 * Workspace frame: dark sidebar on desktop, a bottom bar with a slide-over
 * menu on phones, and a top bar.
 */
export function WorkspaceShell({
  user,
  role,
  business,
  businesses,
  openTradeRequests,
  pendingOrders = 0,
  waiting,
  children,
}: ShellProps) {
  const pathname = usePathname();
  const base = `/w/${business.slug}`;
  const [menuOpen, setMenuOpen] = useState(false);
  const close = () => setMenuOpen(false);
  // Every other page is reached through More, so it shows where you are.
  const inBar = business.sells
    ? pathname === base ||
      pathname.startsWith(`${base}/products`) ||
      pathname.startsWith(`${base}/orders`)
    : pathname.startsWith(`${base}/purchases`) || pathname.startsWith(`${base}/team`);
  return (
    <div className="flex flex-1">
      <aside className="hidden w-sidebar shrink-0 lg:block print:hidden">
        <div className="fixed inset-y-0 left-0 w-sidebar overflow-y-auto bg-brand-900">
          <SidebarContents
            business={business}
            businesses={businesses}
            role={role}
            openTradeRequests={openTradeRequests}
            pendingOrders={pendingOrders}
          />
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-border bg-surface px-4 lg:px-6 print:hidden">
          <span className="min-w-0 flex-1 truncate text-body font-semibold text-text lg:hidden">
            {business.name}
          </span>
          <div className="ml-auto flex items-center gap-1 lg:ml-0 lg:flex-1">
            {business.sells ? <WorkspaceSearch slug={business.slug} /> : null}
            <span aria-hidden className="hidden flex-1 lg:block" />
            {business.sells ? <NotificationBell items={waiting} /> : null}
            <UserMenu user={user} role={role} />
          </div>
        </header>
        <main className="mx-auto w-full max-w-content flex-1 px-4 py-6 lg:px-6 lg:py-8 print:max-w-none print:p-0">
          <ToastProvider aboveBar>{children}</ToastProvider>
        </main>
        <BottomBar label="Main">
          {business.sells ? (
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
          )}
          <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
            <DialogTrigger asChild>
              <BottomBarButton icon={Menu} label="More" active={!inBar} />
            </DialogTrigger>
            <NavPanelContent title="Menu">
              <SidebarContents
                business={business}
                businesses={businesses}
                role={role}
                openTradeRequests={openTradeRequests}
                pendingOrders={pendingOrders}
                onNavigate={close}
              />
            </NavPanelContent>
          </Dialog>
        </BottomBar>
      </div>
    </div>
  );
}

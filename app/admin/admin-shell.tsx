"use client";

import { Building2, House, MailPlus, Search } from "lucide-react";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import type { AdminLevel } from "@/lib/tenancy";
import { signOut } from "@/modules/accounts/auth-actions";
import { AppFrame, SidebarColumn } from "@/ui/app-frame";
import { Badge } from "@/ui/badge";
import { BottomBarLink } from "@/ui/bottom-bar";
import { Input } from "@/ui/input";
import { SidebarNav } from "@/ui/sidebar-nav";
import { UserMenu, type MenuUser } from "@/ui/user-menu";
import { adminMenu, waitingLabel } from "./admin-menu";

const levelLabels: Record<AdminLevel, string> = {
  super: "Super admin",
  restricted: "Restricted admin",
};

/** Finds any business from any other page. Phones use the search on the Businesses page. */
function AdminSearch() {
  return (
    <form
      action="/admin/businesses"
      method="get"
      role="search"
      aria-label="Search all businesses"
      className="relative hidden w-80 lg:block"
    >
      <Search
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-3 my-auto size-5 text-text-secondary"
        strokeWidth={1.5}
      />
      <input type="hidden" name="status" value="all" />
      <Input
        name="q"
        type="search"
        aria-label="Name, store address or owner email"
        placeholder="Name, store address or owner email"
        className="pl-10"
      />
    </form>
  );
}

/** Super Admin in the shared frame, with its own menu. */
export function AdminShell({
  user,
  level,
  waitingStores,
  newRegistrations,
  children,
}: {
  user: MenuUser;
  level: AdminLevel;
  waitingStores: number;
  newRegistrations: number;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const inBusinesses = pathname.startsWith("/admin/businesses");
  const inInvitations = pathname.startsWith("/admin/invitations");
  const groups = adminMenu({
    pathname,
    waitingStores,
    newRegistrations,
    showAccess: level === "super",
  });
  return (
    <AppFrame
      title="Super Admin"
      inBar={pathname === "/admin" || inBusinesses || inInvitations}
      sidebar={(onNavigate) => (
        <SidebarColumn>
          <Badge className="mx-2 self-start">Super Admin</Badge>
          <SidebarNav label="Super Admin" groups={groups} footer={[]} onNavigate={onNavigate} />
        </SidebarColumn>
      )}
      topBar={
        <>
          {pathname === "/admin/businesses" ? null : <AdminSearch />}
          <span aria-hidden className="hidden flex-1 lg:block" />
          <UserMenu
            user={user}
            role={levelLabels[level]}
            links={[{ href: "/w", label: "Your workspace" }]}
            signOut={signOut}
          />
        </>
      }
      bar={
        <>
          <BottomBarLink
            href="/admin"
            icon={House}
            label="Overview"
            active={pathname === "/admin"}
          />
          <BottomBarLink
            href="/admin/businesses"
            icon={Building2}
            label="Businesses"
            count={waitingStores}
            countLabel={waitingLabel(waitingStores)}
            active={inBusinesses}
          />
          <BottomBarLink
            href="/admin/invitations"
            icon={MailPlus}
            label="Invitations"
            active={inInvitations}
          />
        </>
      }
    >
      {children}
    </AppFrame>
  );
}

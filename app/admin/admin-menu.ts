import {
  Building2,
  ClipboardList,
  House,
  MailPlus,
  Presentation,
  ScrollText,
  UserCog,
  type LucideIcon,
} from "lucide-react";
import type { SidebarGroup, SidebarItem } from "@/ui/sidebar-nav";

export function waitingLabel(count: number): string {
  return count === 1 ? "1 store waiting" : `${count.toLocaleString("en-US")} stores waiting`;
}

export function registrationsLabel(count: number): string {
  return count === 1 ? "1 new registration" : `${count.toLocaleString("en-US")} new registrations`;
}

/**
 * The Super Admin menu: running the platform, never the seller's work. It is not a
 * permission; each page and the database check the person themselves. A new item belongs
 * here only once its page works.
 */
export function adminMenu({
  pathname,
  waitingStores,
  newRegistrations,
  showAccess,
}: {
  pathname: string;
  /** Stores whose owner asked DEALER to open them. */
  waitingStores: number;
  /** Beta registrations nobody has looked after yet. */
  newRegistrations: number;
  /** Only super admins can open the access log. */
  showAccess: boolean;
}): SidebarGroup[] {
  const page = (href: string, icon: LucideIcon, label: string): SidebarItem => ({
    href,
    icon,
    label,
    active: pathname === href || pathname.startsWith(`${href}/`),
  });
  return [
    { items: [{ ...page("/admin", House, "Overview"), active: pathname === "/admin" }] },
    {
      label: "Sellers",
      items: [
        {
          ...page("/admin/businesses", Building2, "Businesses"),
          count: waitingStores,
          countLabel: waitingLabel(waitingStores),
        },
        {
          ...page("/admin/registrations", ClipboardList, "Beta registrations"),
          count: newRegistrations,
          countLabel: registrationsLabel(newRegistrations),
        },
        page("/admin/invitations", MailPlus, "Invitations"),
        page("/admin/demos", Presentation, "Demos"),
      ],
    },
    {
      label: "Security",
      items: [
        page("/admin/audit", ScrollText, "Audit log"),
        ...(showAccess ? [page("/admin/access", UserCog, "Admin access")] : []),
      ],
    },
  ];
}

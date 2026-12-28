import {
  BadgePercent,
  Building2,
  ChartColumn,
  CircleHelp,
  ClipboardList,
  ExternalLink,
  Handshake,
  House,
  Package,
  ReceiptText,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Store,
  Users,
  type LucideIcon,
} from "lucide-react";
import { storePath } from "@/lib/store-path";
import type { Role } from "@/modules/accounts/schema";
import type { SidebarGroup, SidebarItem } from "@/ui/sidebar-nav";

export type WorkspaceMenuInput = {
  slug: string;
  role: Role;
  /** False for a business that only buys. */
  sells: boolean;
  /** Buyers can use the store. Until then the team sees a preview. */
  storeOpen: boolean;
  pathname: string;
  pendingOrders: number;
  openTradeRequests: number;
  /** Where "Help and feedback" writes to. Without an address the item is left out. */
  helpEmail: string | null;
};

export function pendingLabel(count: number): string {
  return count === 1 ? "1 pending order" : `${count.toLocaleString("en-US")} pending orders`;
}

function requestsLabel(count: number): string {
  return count === 1 ? "1 open request" : `${count.toLocaleString("en-US")} open requests`;
}

/**
 * The workspace menu. Daily work comes first and setup sits at the bottom. It only shows
 * what the person may open; the pages check the role themselves. A new item belongs here
 * when people open it weekly, otherwise it is a tab on the page it belongs to.
 */
export function workspaceMenu(input: WorkspaceMenuInput): {
  groups: SidebarGroup[];
  footer: SidebarItem[];
} {
  const { slug, role, sells, storeOpen, pathname, pendingOrders, openTradeRequests, helpEmail } =
    input;
  const base = `/w/${slug}`;
  const owner = role === "owner";
  const page = (path: string, icon: LucideIcon, label: string): SidebarItem => ({
    href: `${base}/${path}`,
    icon,
    label,
    active: pathname === `${base}/${path}` || pathname.startsWith(`${base}/${path}/`),
  });

  const purchases = page("purchases", ShoppingBag, "Purchases");
  const setup = [
    page("team", Users, "Team"),
    ...(owner ? [page("settings", Settings, "Settings")] : []),
  ];
  const help = helpEmail
    ? [
        {
          href: `mailto:${helpEmail}?subject=${encodeURIComponent("DEALER help and feedback")}`,
          icon: CircleHelp,
          label: "Help and feedback",
        },
      ]
    : [];
  if (!sells) return { groups: [{ items: [purchases, ...setup] }], footer: help };

  return {
    groups: [
      { items: [{ href: base, icon: House, label: "Overview", active: pathname === base }] },
      {
        label: "Selling",
        items: [
          {
            ...page("orders", ClipboardList, "Orders"),
            count: pendingOrders,
            countLabel: pendingLabel(pendingOrders),
          },
          page("bills", ReceiptText, "Bills"),
          ...(owner
            ? [
                page("customers", Building2, "Customers"),
                {
                  ...page("trade-requests", Handshake, "Trade requests"),
                  count: openTradeRequests,
                  countLabel: requestsLabel(openTradeRequests),
                },
              ]
            : []),
        ],
      },
      {
        label: "Catalogue",
        items: [
          page("products", Package, "Products"),
          ...(owner ? [page("price-lists", BadgePercent, "Price lists")] : []),
        ],
      },
      {
        label: "Online store",
        items: [
          ...(owner
            ? [page("storefront", Store, "Storefront"), page("checkout", ShoppingCart, "Checkout")]
            : []),
          page("analytics", ChartColumn, "Analytics"),
          {
            href: storePath(slug),
            icon: ExternalLink,
            label: storeOpen ? "View store" : "Preview store",
            newTab: true,
          },
        ],
      },
      { label: "Buying", items: [purchases] },
    ],
    footer: [...setup, ...help],
  };
}

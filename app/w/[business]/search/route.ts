// The workspace search (docs/specs/M6-launch.md, ticket 6), for members of the business.
// A route, not an action: actions run one at a time and would hold up navigation.
import { getCurrentUser } from "@/lib/auth";
import { hitRateLimit, rateLimitKey, rateLimits } from "@/lib/rate-limit";
import { readSearchText, searchLimit, type SearchGroup } from "@/lib/workspace-search";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { formatWhatsapp } from "@/modules/accounts/rules";
import { searchProducts } from "@/modules/catalog/queries";
import { searchOrderCustomers, searchOrders } from "@/modules/orders/orders-list";
import { orderStatusLabels } from "@/modules/orders/rules";
import { searchCustomers } from "@/modules/pricing/trade-customers";

const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

export async function GET(request: Request, context: RouteContext<"/w/[business]/search">) {
  const { business: slug } = await context.params;
  const user = await getCurrentUser();
  const membership = user
    ? (await listMyBusinesses(user.id)).find(
        (item) => item.slug === slug && item.status === "active" && item.storeState !== "none",
      )
    : null;
  if (!user || !membership) return new Response("Not found", { status: 404, headers });

  const text = readSearchText(new URL(request.url).searchParams.get("q"));
  if (!text) return Response.json({ groups: [] }, { headers });
  const key = rateLimitKey("workspace-search", membership.id, user.id);
  if (!(await hitRateLimit(key, rateLimits.workspaceSearch))) {
    return new Response("Too many searches", { status: 429, headers });
  }
  const who = [membership.id, user.id, text, searchLimit] as const;
  const [products, orders, buyers, people] = await Promise.all([
    searchProducts(...who),
    searchOrders(...who),
    // Trade access is owner work: staff do not see who the approved buyers are.
    membership.role === "owner" ? searchCustomers(...who) : [],
    searchOrderCustomers(...who),
  ]);
  const base = `/w/${membership.slug}`;
  const groups: SearchGroup[] = [
    {
      label: "Products",
      results: products.map((product) => ({
        id: product.id,
        title: product.name,
        ...(product.sku ? { code: product.sku } : {}),
        detail: product.status === "hidden" ? "Hidden" : "",
        href: `${base}/products?edit=${product.id}`,
      })),
    },
    {
      label: "Orders",
      results: orders.map((order) => ({
        id: order.id,
        title: order.number,
        titleIsCode: true,
        detail: `${order.customerName} · ${orderStatusLabels[order.status]}`,
        href: `${base}/orders?status=all&order=${order.id}`,
      })),
    },
    {
      label: "Customers",
      results: [
        ...buyers.map((buyer) => ({
          id: buyer.id,
          title: buyer.name,
          detail: ["Trade buyer", buyer.priceListName].filter(Boolean).join(" · "),
          href: `${base}/customers?customer=${buyer.id}`,
        })),
        ...people.map((person) => ({
          id: person.phone,
          title: person.name,
          detail: `${formatWhatsapp(`+${person.phone}`)} · ${person.orders} ${person.orders === 1 ? "order" : "orders"}`,
          href: `${base}/orders?status=all&q=${person.phone}`,
        })),
      ].slice(0, searchLimit),
    },
  ];
  return Response.json({ groups: groups.filter((group) => group.results.length > 0) }, { headers });
}

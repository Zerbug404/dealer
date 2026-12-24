// The buyer's bill as a PDF, for whoever may open the order in full (docs/specs/M5-billing.md,
// ticket 7; decision 0030). Anyone else goes to the order page, whether or not there is a bill.
// Made on request, never cached or indexed (decision 0012).
import { createHash } from "node:crypto";
import { hitRateLimit, rateLimitKey, rateLimits } from "@/lib/rate-limit";
import { billPdfHeaders } from "@/modules/billing/bill-document";
import { openOrderBill } from "@/modules/billing/bill-link";
import { renderBillPdf } from "@/modules/billing/pdf/bill-pdf";
import { openOrder } from "@/modules/orders/order-link";
import { currentOrderVisitor } from "@/modules/orders/order-visitor";

export async function GET(_request: Request, context: RouteContext<"/o/[token]/bill/pdf">) {
  const { token } = await context.params;
  const visitor = await currentOrderVisitor();
  const order = await openOrder(token, visitor);
  if (!order?.viewer) {
    return new Response(null, {
      status: 303,
      headers: {
        Location: `/o/${encodeURIComponent(token)}`,
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  }
  const bill = await openOrderBill(token, visitor);
  if (!bill) {
    return new Response("Not found", {
      status: 404,
      headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" },
    });
  }
  // The key holds a hash: the token itself opens the order.
  const key = rateLimitKey("order-bill-pdf", createHash("sha256").update(token).digest("hex"));
  if (!(await hitRateLimit(key, rateLimits.orderBillPdf))) {
    return new Response("Too many downloads. Try again in 10 minutes.", {
      status: 429,
      headers: {
        "Cache-Control": "private, no-store",
        "Retry-After": String(rateLimits.orderBillPdf.seconds),
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  }
  const pdf = await renderBillPdf(bill);
  return new Response(new Uint8Array(pdf), {
    headers: { ...billPdfHeaders(bill), "Referrer-Policy": "no-referrer" },
  });
}

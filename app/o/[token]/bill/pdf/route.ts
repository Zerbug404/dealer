// The buyer's bill as a PDF, for anyone holding the order link (docs/specs/M5-billing.md,
// ticket 7). Made on request, never cached or indexed (decision 0012).
import { createHash } from "node:crypto";
import { hitRateLimit, rateLimitKey, rateLimits } from "@/lib/rate-limit";
import { billPdfHeaders } from "@/modules/billing/bill-document";
import { getBillByToken } from "@/modules/billing/bill-link";
import { renderBillPdf } from "@/modules/billing/pdf/bill-pdf";
import { getOrderByToken } from "@/modules/orders/order-link";

export async function GET(_request: Request, context: RouteContext<"/o/[token]/bill/pdf">) {
  const { token } = await context.params;
  const order = await getOrderByToken(token);
  const bill = order ? await getBillByToken(token, order.number) : null;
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

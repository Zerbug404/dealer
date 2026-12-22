// The bill as a PDF for members of the business (docs/specs/M5-billing.md, ticket 7).
// Made on request from the stored bill and never cached (decision 0012).
import { getCurrentUser } from "@/lib/auth";
import { getBusinessDetails, listMyBusinesses } from "@/modules/accounts/businesses";
import { billDocument, billPdfHeaders } from "@/modules/billing/bill-document";
import { getBill } from "@/modules/billing/bills";
import { renderBillPdf } from "@/modules/billing/pdf/bill-pdf";

const notFound = () =>
  new Response("Not found", {
    status: 404,
    headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" },
  });

export async function GET(
  _request: Request,
  context: RouteContext<"/w/[business]/bills/[id]/pdf">,
) {
  const { business: slug, id } = await context.params;
  const user = await getCurrentUser();
  if (!user) return notFound();
  const membership = (await listMyBusinesses(user.id)).find(
    (item) => item.slug === slug && item.status === "active",
  );
  if (!membership) return notFound();
  const bill = await getBill(membership.id, user.id, id);
  if (!bill) return notFound();
  const { timeZone } = await getBusinessDetails(membership.id, user.id);
  const document = billDocument(bill, timeZone);
  const pdf = await renderBillPdf(document);
  return new Response(new Uint8Array(pdf), { headers: billPdfHeaders(document) });
}

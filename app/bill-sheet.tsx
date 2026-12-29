import { formatBillMoney } from "@/lib/money";
import { formatDate } from "@/lib/time";
import { formatWhatsapp } from "@/modules/accounts/rules";
import type { BillDocument } from "@/modules/billing/bill-document";
import { balanceOf, billLabelWords, paymentStatusLabels } from "@/modules/billing/rules";
import { savedQuantity } from "@/modules/catalog/units";
import { formatPercentOff } from "@/modules/pricing/rules";
import { Card, CardBody } from "@/ui/card";

// The bill itself, the same for the business (workspace) and the buyer (order link),
// on screen and in print. The PDF (src/modules/billing/pdf) follows the same layout.

function Party({ title, lines }: { title: string; lines: (string | undefined | null)[] }) {
  const shown = lines.filter((line): line is string => Boolean(line));
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <h2 className="text-small font-medium text-text-secondary">{title}</h2>
      {shown.map((line, index) => (
        <p
          key={index}
          className={
            index === 0
              ? "text-body font-semibold text-text"
              : "text-body whitespace-pre-line text-text"
          }
        >
          {line}
        </p>
      ))}
    </div>
  );
}

function Amount({
  label,
  cents,
  currency,
  strong,
  minus,
}: {
  label: string;
  cents: number;
  currency: string;
  strong?: boolean;
  /** Taken off the total (the discount). */
  minus?: boolean;
}) {
  return (
    <div
      className={
        strong
          ? "-mx-3 flex justify-between gap-4 rounded-md bg-brand-50 px-3 py-2 text-body font-semibold text-text"
          : "flex justify-between gap-4 text-body text-text"
      }
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">
        {minus ? "− " : ""}
        {formatBillMoney(cents, currency)}
      </dd>
    </div>
  );
}

/** The bill as a document: header, parties, lines, totals and footer. */
export function BillSheet({ bill }: { bill: BillDocument }) {
  const name = billLabelWords[bill.label];
  const balance = balanceOf(bill.paidTotal, bill.total);
  const seller = bill.seller;
  return (
    <Card className="max-w-4xl print:max-w-none print:border-0 print:shadow-none">
      <CardBody className="flex flex-col gap-8 print:p-0">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-1">
            <p className="text-title-sm font-semibold text-text">
              {name.title}
              {bill.voided ? " (void)" : ""}
            </p>
            <p className="font-mono text-body text-text">{bill.number}</p>
          </div>
          <dl className="flex flex-col gap-1 text-body sm:text-right">
            <div className="flex gap-2 sm:justify-end">
              <dt className="text-text-secondary">Issued</dt>
              <dd className="text-text">{formatDate(bill.issuedAt, bill.timeZone)}</dd>
            </div>
            <div className="flex gap-2 sm:justify-end">
              <dt className="text-text-secondary">Status</dt>
              <dd className="text-text">
                {bill.voided ? "Void" : paymentStatusLabels[bill.paymentStatus]}
              </dd>
            </div>
            {bill.orderNumber ? (
              <div className="flex gap-2 sm:justify-end">
                <dt className="text-text-secondary">Order</dt>
                <dd className="font-mono text-text">{bill.orderNumber}</dd>
              </div>
            ) : null}
          </dl>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          <Party
            title="From"
            lines={[
              seller.name,
              seller.tradingName && seller.tradingName !== seller.name
                ? `Trading as ${seller.tradingName}`
                : null,
              seller.address,
              seller.phone ? formatWhatsapp(seller.phone) : null,
              seller.vatNumber ? `VAT number ${seller.vatNumber}` : null,
            ]}
          />
          <Party
            title="To"
            lines={[
              bill.buyer.name,
              bill.buyer.shop,
              bill.buyer.phone ? formatWhatsapp(`+${bill.buyer.phone.replace(/^\+/, "")}`) : null,
              bill.buyer.address,
            ]}
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-body">
            <thead>
              <tr className="border-b border-border text-left text-small font-medium text-text-secondary">
                <th scope="col" className="py-2 pr-4 font-medium">
                  Item
                </th>
                <th scope="col" className="hidden py-2 pr-4 text-right font-medium sm:table-cell">
                  Unit price
                </th>
                <th scope="col" className="hidden py-2 pr-4 text-right font-medium sm:table-cell">
                  Qty
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Total
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {bill.lines.map((line, index) => (
                <tr key={index} className="align-top">
                  <td className="py-3 pr-4">
                    <p className="text-text">{line.productName}</p>
                    <p className="text-small text-text-secondary">
                      {[line.variantLabel, `SKU ${line.sku}`].filter(Boolean).join(" · ")}
                    </p>
                    <p className="text-small text-text-secondary tabular-nums sm:hidden">
                      {savedQuantity(line.quantity, line.unit)} ×{" "}
                      <span className="whitespace-nowrap">
                        {formatBillMoney(line.unitPrice, bill.currency)}
                      </span>
                    </p>
                  </td>
                  <td className="hidden py-3 pr-4 text-right tabular-nums sm:table-cell">
                    {formatBillMoney(line.unitPrice, bill.currency)}
                  </td>
                  <td className="hidden py-3 pr-4 text-right tabular-nums sm:table-cell">
                    {savedQuantity(line.quantity, line.unit)}
                  </td>
                  <td className="py-3 text-right whitespace-nowrap tabular-nums">
                    {formatBillMoney(line.lineTotal, bill.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <dl className="flex flex-col gap-2 sm:ml-auto sm:w-80">
          <Amount label="Subtotal" cents={bill.subtotal} currency={bill.currency} />
          {bill.discount > 0 ? (
            <Amount label="Discount" cents={bill.discount} currency={bill.currency} minus />
          ) : null}
          {bill.deliveryFee > 0 ? (
            <Amount label="Delivery" cents={bill.deliveryFee} currency={bill.currency} />
          ) : null}
          {bill.vatRateBp > 0 ? (
            <Amount
              label={`VAT ${formatPercentOff(bill.vatRateBp)}`}
              cents={bill.vat}
              currency={bill.currency}
            />
          ) : null}
          <Amount label="Total" cents={bill.total} currency={bill.currency} strong />
          {bill.paidTotal > 0 && !bill.voided ? (
            <>
              <Amount label="Paid" cents={bill.paidTotal} currency={bill.currency} />
              <Amount label="Balance" cents={balance} currency={bill.currency} />
            </>
          ) : null}
        </dl>

        {bill.footer ? (
          <p className="border-t border-border pt-4 text-body whitespace-pre-line text-text-secondary">
            {bill.footer}
          </p>
        ) : null}
      </CardBody>
    </Card>
  );
}

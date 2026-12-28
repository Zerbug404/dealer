// What a bill shows, shared by the workspace bill page, the buyer's bill page and the
// PDF (docs/specs/M5-billing.md). Buyer-safe: no ids, payments, references or notes.
import type { BillBuyer, BillLabel, BillSeller, PaymentStatus } from "./schema";

export type BillDocumentLine = {
  productName: string;
  variantLabel: string;
  sku: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  /** Null for a bill from before units were kept. */
  unit: string | null;
};

export type BillDocument = {
  number: string;
  orderNumber: string | null;
  label: BillLabel;
  issuedAt: Date;
  /** The seller's time zone, for the issue date. */
  timeZone: string;
  seller: BillSeller;
  buyer: BillBuyer;
  footer: string | null;
  currency: string;
  vatRateBp: number;
  subtotal: number;
  discount: number;
  deliveryFee: number;
  vat: number;
  total: number;
  paidTotal: number;
  paymentStatus: PaymentStatus;
  voided: boolean;
  lines: BillDocumentLine[];
};

/** "bill-HL-B00007.pdf" or "invoice-HL-B00007.pdf". */
export function billFileName(document: Pick<BillDocument, "label" | "number">): string {
  return `${document.label}-${document.number.replace(/[^A-Za-z0-9-]/g, "")}.pdf`;
}

/** The document for a bill the business reads (see bills.ts getBill). */
export function billDocument(
  bill: Omit<BillDocument, "timeZone" | "lines"> & {
    lines: (BillDocumentLine & { id?: string })[];
  },
  timeZone: string,
): BillDocument {
  return {
    number: bill.number,
    orderNumber: bill.orderNumber,
    label: bill.label,
    issuedAt: bill.issuedAt,
    timeZone,
    seller: bill.seller,
    buyer: bill.buyer,
    footer: bill.footer,
    currency: bill.currency,
    vatRateBp: bill.vatRateBp,
    subtotal: bill.subtotal,
    discount: bill.discount,
    deliveryFee: bill.deliveryFee,
    vat: bill.vat,
    total: bill.total,
    paidTotal: bill.paidTotal,
    paymentStatus: bill.paymentStatus,
    voided: bill.voided,
    lines: bill.lines.map((line) => ({
      productName: line.productName,
      variantLabel: line.variantLabel,
      sku: line.sku,
      unitPrice: line.unitPrice,
      quantity: line.quantity,
      lineTotal: line.lineTotal,
      unit: line.unit,
    })),
  };
}

/** Headers for a bill PDF: a download, never cached or indexed. */
export function billPdfHeaders(document: Pick<BillDocument, "label" | "number">) {
  return {
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="${billFileName(document)}"`,
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
  };
}

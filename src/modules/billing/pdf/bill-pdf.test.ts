import { describe, expect, it } from "vitest";
import type { BillDocument } from "../bill-document";
import { renderBillPdf } from "./bill-pdf";

// The bill PDF (docs/specs/M5-billing.md, ticket 7): a real PDF, one A4 page for
// 20 lines.
function bill(lines: number): BillDocument {
  return {
    number: "HL-B00007",
    orderNumber: "HL-00012",
    label: "invoice",
    issuedAt: new Date("2026-12-20T04:54:00Z"),
    timeZone: "Asia/Colombo",
    seller: {
      name: "Haction Lanka (Pvt) Ltd",
      tradingName: "Haction Lanka",
      address: "12 Main Street\nColombo 03",
      phone: "+94771234567",
      vatNumber: "123456789-7000",
    },
    buyer: { name: "Nimal Perera", shop: "Nimal Stores", phone: "94771234568", address: "Kandy" },
    footer: "Bank: Commercial Bank, 1234567890. Thank you for your business.",
    currency: "LKR",
    vatRateBp: 1800,
    subtotal: lines * 129_900,
    discount: 10_000,
    deliveryFee: 50_000,
    vat: 0,
    total: lines * 129_900 + 40_000,
    paidTotal: 100_000,
    paymentStatus: "part_paid",
    voided: false,
    lines: Array.from({ length: lines }, (_, index) => ({
      productName: `Bluetooth headphones Pro model ${index + 1}`,
      variantLabel: "Black · Size L",
      sku: `BTH-${index + 1}`,
      unitPrice: 129_900,
      quantity: 1,
      unit: "piece",
      lineTotal: 129_900,
    })),
  };
}

const pages = (pdf: Buffer) => pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)?.length ?? 0;

describe("renderBillPdf", () => {
  it("makes one A4 page for 20 lines, with Geist embedded", async () => {
    const pdf = await renderBillPdf(bill(20));
    const text = pdf.toString("latin1");
    expect(text.startsWith("%PDF-")).toBe(true);
    expect(pages(pdf)).toBe(1);
    expect(text).toMatch(/MediaBox\s*\[0 0 595\.\d+ 841\.\d+\]/);
    expect(text).toMatch(/\/FontName\s*\/[A-Z]{6}\+Geist/);
  }, 20_000);

  it("continues on a second page when the lines do not fit", async () => {
    expect(pages(await renderBillPdf(bill(60)))).toBeGreaterThan(1);
  }, 20_000);
});

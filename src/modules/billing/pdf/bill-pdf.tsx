// The bill as a PDF (docs/specs/M5-billing.md, ticket 7; decision 0012): made on
// request from the stored bill, never stored. A4, Geist embedded, up to 20 lines on
// one page. Server only.
import { join } from "node:path";
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { formatBillMoney } from "@/lib/money";
import { formatDate } from "@/lib/time";
import { formatWhatsapp } from "@/modules/accounts/rules";
import { savedQuantity } from "@/modules/catalog/units";
import { formatPercentOff } from "@/modules/pricing/rules";
import type { BillDocument } from "../bill-document";
import { balanceOf, billLabelWords, paymentStatusLabels } from "../rules";
import { pdfColours } from "./tokens";

const fonts = join(process.cwd(), "assets/fonts");
let registered = false;

function registerFonts() {
  if (registered) return;
  Font.register({
    family: "Geist",
    fonts: [
      { src: join(fonts, "Geist-Regular.ttf"), fontWeight: 400 },
      { src: join(fonts, "Geist-SemiBold.ttf"), fontWeight: 600 },
    ],
  });
  Font.register({ family: "GeistMono", src: join(fonts, "GeistMono-Medium.ttf") });
  // Words are never broken with hyphens.
  Font.registerHyphenationCallback((word) => [word]);
  registered = true;
}

function styles() {
  const colour = pdfColours();
  return StyleSheet.create({
    page: {
      padding: 40,
      fontFamily: "Geist",
      fontSize: 9,
      color: colour.text,
      backgroundColor: colour.surface,
    },
    header: { flexDirection: "row", justifyContent: "space-between", marginBottom: 18 },
    title: { fontSize: 18, fontWeight: 600, color: colour["brand-900"] },
    mono: { fontFamily: "GeistMono" },
    meta: { alignItems: "flex-end", gap: 3 },
    metaRow: { flexDirection: "row", gap: 6 },
    muted: { color: colour["text-secondary"] },
    parties: { flexDirection: "row", gap: 24, marginBottom: 18 },
    party: { flex: 1, gap: 2 },
    partyTitle: { fontSize: 8.5, color: colour["text-secondary"], marginBottom: 2 },
    strong: { fontWeight: 600 },
    tableHead: {
      flexDirection: "row",
      borderBottomWidth: 1,
      borderBottomColor: colour.border,
      paddingBottom: 5,
      fontSize: 8.5,
      color: colour["text-secondary"],
    },
    row: {
      flexDirection: "row",
      borderBottomWidth: 1,
      borderBottomColor: colour.border,
      paddingVertical: 3.5,
    },
    item: { flex: 1, paddingRight: 8 },
    unit: { width: 90, textAlign: "right", paddingRight: 8 },
    qty: { width: 40, textAlign: "right", paddingRight: 8 },
    total: { width: 90, textAlign: "right" },
    small: { fontSize: 8, color: colour["text-secondary"] },
    totals: { marginTop: 10, marginLeft: "auto", width: 230, gap: 3 },
    amount: { flexDirection: "row", justifyContent: "space-between" },
    grand: {
      flexDirection: "row",
      justifyContent: "space-between",
      backgroundColor: colour["brand-50"],
      paddingVertical: 5,
      paddingHorizontal: 6,
      marginHorizontal: -6,
      borderRadius: 4,
      fontWeight: 600,
    },
    footer: {
      marginTop: 18,
      paddingTop: 8,
      borderTopWidth: 1,
      borderTopColor: colour.border,
      color: colour["text-secondary"],
    },
  });
}

function Amount({
  label,
  value,
  style,
}: {
  label: string;
  value: string;
  style: ReturnType<typeof styles>["amount"];
}) {
  return (
    <View style={style}>
      <Text>{label}</Text>
      <Text>{value}</Text>
    </View>
  );
}

function BillPdf({ bill }: { bill: BillDocument }) {
  const s = styles();
  // Wider when a quantity carries its unit; bills from before units were kept print as they did.
  const qty = bill.lines.some((line) => line.unit) ? [s.qty, { width: 80 }] : s.qty;
  const name = billLabelWords[bill.label];
  const money = (cents: number) => formatBillMoney(cents, bill.currency);
  const seller = bill.seller;
  const from = [
    seller.tradingName && seller.tradingName !== seller.name
      ? `Trading as ${seller.tradingName}`
      : null,
    seller.address,
    seller.phone ? formatWhatsapp(seller.phone) : null,
    seller.vatNumber ? `VAT number ${seller.vatNumber}` : null,
  ].filter((line): line is string => Boolean(line));
  const to = [
    bill.buyer.shop,
    bill.buyer.phone ? formatWhatsapp(`+${bill.buyer.phone.replace(/^\+/, "")}`) : null,
    bill.buyer.address,
  ].filter((line): line is string => Boolean(line));
  const status = bill.voided ? "Void" : paymentStatusLabels[bill.paymentStatus];

  return (
    <Document title={`${name.title} ${bill.number}`} author={seller.name} creator="DEALER">
      <Page size="A4" style={s.page}>
        <View style={s.header}>
          <View>
            <Text style={s.title}>
              {name.title}
              {bill.voided ? " (void)" : ""}
            </Text>
            <Text style={s.mono}>{bill.number}</Text>
          </View>
          <View style={s.meta}>
            <View style={s.metaRow}>
              <Text style={s.muted}>Issued</Text>
              <Text>{formatDate(bill.issuedAt, bill.timeZone)}</Text>
            </View>
            <View style={s.metaRow}>
              <Text style={s.muted}>Status</Text>
              <Text>{status}</Text>
            </View>
            {bill.orderNumber ? (
              <View style={s.metaRow}>
                <Text style={s.muted}>Order</Text>
                <Text style={s.mono}>{bill.orderNumber}</Text>
              </View>
            ) : null}
          </View>
        </View>

        <View style={s.parties}>
          <View style={s.party}>
            <Text style={s.partyTitle}>From</Text>
            <Text style={s.strong}>{seller.name}</Text>
            {from.map((line, index) => (
              <Text key={index}>{line}</Text>
            ))}
          </View>
          <View style={s.party}>
            <Text style={s.partyTitle}>To</Text>
            <Text style={s.strong}>{bill.buyer.name}</Text>
            {to.map((line, index) => (
              <Text key={index}>{line}</Text>
            ))}
          </View>
        </View>

        <View style={s.tableHead}>
          <Text style={s.item}>Item</Text>
          <Text style={s.unit}>Unit price</Text>
          <Text style={qty}>Qty</Text>
          <Text style={s.total}>Total</Text>
        </View>
        {bill.lines.map((line, index) => (
          <View key={index} style={s.row} wrap={false}>
            <Text style={s.item}>
              {line.productName}
              <Text style={s.small}>
                {"  "}
                {[line.variantLabel, `SKU ${line.sku}`].filter(Boolean).join(" · ")}
              </Text>
            </Text>
            <Text style={s.unit}>{money(line.unitPrice)}</Text>
            <Text style={qty}>{savedQuantity(line.quantity, line.unit)}</Text>
            <Text style={s.total}>{money(line.lineTotal)}</Text>
          </View>
        ))}

        <View style={s.totals} wrap={false}>
          <Amount label="Subtotal" value={money(bill.subtotal)} style={s.amount} />
          {bill.discount > 0 ? (
            <Amount label="Discount" value={`− ${money(bill.discount)}`} style={s.amount} />
          ) : null}
          {bill.deliveryFee > 0 ? (
            <Amount label="Delivery" value={money(bill.deliveryFee)} style={s.amount} />
          ) : null}
          {bill.vatRateBp > 0 ? (
            <Amount
              label={`VAT ${formatPercentOff(bill.vatRateBp)}`}
              value={money(bill.vat)}
              style={s.amount}
            />
          ) : null}
          <Amount label="Total" value={money(bill.total)} style={s.grand} />
          {bill.paidTotal > 0 && !bill.voided ? (
            <>
              <Amount label="Paid" value={money(bill.paidTotal)} style={s.amount} />
              <Amount
                label="Balance"
                value={money(balanceOf(bill.paidTotal, bill.total))}
                style={s.amount}
              />
            </>
          ) : null}
        </View>

        {bill.footer ? (
          <Text style={s.footer} wrap={false}>
            {bill.footer}
          </Text>
        ) : null}
      </Page>
    </Document>
  );
}

/** The PDF file for a bill. */
export function renderBillPdf(bill: BillDocument): Promise<Buffer> {
  registerFonts();
  return renderToBuffer(<BillPdf bill={bill} />);
}

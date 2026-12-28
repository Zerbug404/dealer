// One order for the seller's order panel, and the changes members make to it
// (docs/specs/M4-orders.md, ticket 8). Everything runs inside withBusiness; edits
// and moves lock the order row first so two people cannot apply conflicting edits.
// The database checks transitions, totals and reasons again (0017_orders.sql).
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Transaction } from "@/lib/db";
import { variantQuantityRules } from "@/modules/catalog/queries";
import { withBusiness } from "@/lib/tenancy";
import {
  applyEdit,
  canMove,
  cleanOrderText,
  cleanReason,
  formatOrderNumber,
  maxLineQuantity,
  maxNoteLength,
  orderActions,
  type OrderStatus,
} from "./rules";
import { orderActivity, orderItems, orders, type OrderActivityKind } from "./schema";

export type OrderLine = {
  id: string;
  productName: string;
  variantLabel: string;
  sku: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  /** What the quantity counts; null for an order from before units were kept. */
  unit: string | null;
  /** The product's current minimum order and pack size, for a changed quantity. */
  minOrderQty: number;
  packSize: number;
};

export type OrderActivityEntry = {
  id: string;
  kind: OrderActivityKind;
  actorUserId: string | null;
  details: Record<string, unknown>;
  createdAt: Date;
};

export type OrderDetail = {
  id: string;
  number: string;
  token: string;
  status: OrderStatus;
  source: "guest" | "business";
  customerName: string;
  customerPhone: string;
  shopName: string | null;
  method: "pickup" | "delivery";
  address: string | null;
  note: string | null;
  storeName: string;
  priceListName: string;
  /** An approved trade list priced the order. */
  trade: boolean;
  subtotal: number;
  deliveryFee: number;
  discount: number;
  total: number;
  declineReason: string | null;
  cancelReason: string | null;
  submittedAt: Date;
  /** Changes with every edit and status change: see `changedSince`. */
  updatedAt: Date;
  lines: OrderLine[];
  activity: OrderActivityEntry[];
};

export class OrderNotShareableError extends Error {
  constructor() {
    super("Only a confirmed order is sent on WhatsApp");
    this.name = "OrderNotShareableError";
  }
}

export class OrderNotFoundError extends Error {
  constructor() {
    super("Order not found");
    this.name = "OrderNotFoundError";
  }
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const orderColumns = {
  id: orders.id,
  number: orders.number,
  prefix: orders.numberPrefix,
  token: orders.token,
  status: orders.status,
  source: orders.source,
  customerName: orders.customerName,
  customerPhone: orders.customerPhone,
  shopName: orders.shopName,
  method: orders.deliveryMethod,
  address: orders.deliveryAddress,
  note: orders.note,
  storeName: orders.storeName,
  priceListName: orders.priceListName,
  trade: orders.trade,
  subtotal: orders.subtotal,
  deliveryFee: orders.deliveryFee,
  discount: orders.discount,
  total: orders.total,
  declineReason: orders.declineReason,
  cancelReason: orders.cancelReason,
  submittedAt: orders.submittedAt,
  updatedAt: orders.updatedAt,
};

/** The order's lines with the current quantity rules of their products. */
async function readLines(tx: Transaction, businessId: string, orderId: string) {
  const rows = await tx
    .select({
      id: orderItems.id,
      variantId: orderItems.variantId,
      productName: orderItems.productName,
      variantLabel: orderItems.variantLabel,
      sku: orderItems.sku,
      unitPrice: orderItems.unitPrice,
      quantity: orderItems.quantity,
      lineTotal: orderItems.lineTotal,
      unit: orderItems.unit,
    })
    .from(orderItems)
    .where(and(eq(orderItems.businessId, businessId), eq(orderItems.orderId, orderId)))
    .orderBy(asc(orderItems.position), asc(orderItems.createdAt));
  const rules = await variantQuantityRules(
    tx,
    businessId,
    rows.flatMap((row) => (row.variantId ? [row.variantId] : [])),
  );
  return rows.map(({ variantId, ...line }) => {
    const rule = variantId ? rules.get(variantId) : undefined;
    // A line accepts any whole quantity when its product is gone, or is now sold by another
    // unit: a minimum of 10 pieces says nothing about 10 boxes.
    const applies = rule && (line.unit === null || line.unit === rule.unit);
    return {
      ...line,
      minOrderQty: applies ? rule.minOrderQty : 1,
      packSize: applies ? rule.packSize : 1,
    };
  });
}

/** The order with its lines and activity, or null when it is not this business's. */
export async function getOrderDetail(
  businessId: string,
  userId: string,
  orderId: string,
): Promise<OrderDetail | null> {
  if (!uuidPattern.test(orderId)) return null;
  return withBusiness(businessId, userId, async ({ tx }) => {
    const [row] = await tx
      .select(orderColumns)
      .from(orders)
      .where(and(eq(orders.businessId, businessId), eq(orders.id, orderId)));
    if (!row) return null;
    const [lines, activity] = await Promise.all([
      readLines(tx, businessId, orderId),
      tx
        .select({
          id: orderActivity.id,
          kind: orderActivity.kind,
          actorUserId: orderActivity.actorUserId,
          details: orderActivity.details,
          createdAt: orderActivity.createdAt,
        })
        .from(orderActivity)
        .where(and(eq(orderActivity.businessId, businessId), eq(orderActivity.orderId, orderId)))
        .orderBy(asc(orderActivity.createdAt), asc(orderActivity.id)),
    ]);
    const { prefix, number, ...rest } = row;
    return { ...rest, number: formatOrderNumber(prefix, number), lines, activity };
  });
}

/**
 * Writes activity rows. Raw SQL that names its columns: members may insert only
 * business_id, order_id, actor_user_id, kind and details (0017_orders.sql), while
 * Drizzle's insert would list every column.
 */
async function insertActivity(
  tx: Transaction,
  rows: {
    businessId: string;
    orderId: string;
    actorUserId: string;
    kind: OrderActivityKind;
    details: Record<string, unknown>;
  }[],
) {
  for (const row of rows) {
    await tx.execute(sql`insert into order_activity (business_id, order_id, actor_user_id, kind, details)
      values (${row.businessId}, ${row.orderId}, ${row.actorUserId}, ${row.kind}, ${JSON.stringify(row.details)}::jsonb)`);
  }
}

/** The order was saved after the version on the member's screen, so they may not have seen its totals. */
function changedSince(order: { updatedAt: Date }, seen: Date | undefined): boolean {
  return seen !== undefined && order.updatedAt.getTime() !== seen.getTime();
}

/** Locks the order for a change and returns its status and fee, or throws. */
async function lockOrder(tx: Transaction, businessId: string, orderId: string) {
  if (!uuidPattern.test(orderId)) throw new OrderNotFoundError();
  const [row] = await tx
    .select({
      status: orders.status,
      deliveryFee: orders.deliveryFee,
      discount: orders.discount,
      updatedAt: orders.updatedAt,
    })
    .from(orders)
    .where(and(eq(orders.businessId, businessId), eq(orders.id, orderId)))
    .for("update");
  if (!row) throw new OrderNotFoundError();
  return row;
}

/**
 * Activity details must stay within 4 KB as stored jsonb (0017_orders.sql), which is
 * larger than the JSON text for many small entries. At most `shownLines` lines are
 * named per list and the text is kept to `detailsBudget` bytes; the test with 200
 * short names checks the stored size.
 */
const detailsBudget = 1500;
const shownLines = 10;

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

/** Up to `max` whole characters, so a name is never cut inside an emoji or a conjunct. */
function shortName(name: string, max = 40): string {
  const characters = Array.from(graphemes.segment(name), (part) => part.segment);
  return characters.length > max ? `${characters.slice(0, max).join("")}…` : name;
}

/** Adds items to `list` while the details stay within the byte budget. */
function fitWithin<T>(details: Record<string, unknown>, key: string, items: T[]): void {
  const kept: T[] = [];
  for (const item of items.slice(0, shownLines)) {
    const next = { ...details, [key]: [...kept, item] };
    if (new TextEncoder().encode(JSON.stringify(next)).length > detailsBudget) break;
    kept.push(item);
  }
  if (kept.length > 0) details[key] = kept;
}

export type EditInput = {
  quantities: Record<string, number>;
  removed: string[];
  discount: number;
};

export type EditOutcome =
  | { ok: true }
  | {
      ok: false;
      reason: "changed" | "not-pending" | "no-lines" | "quantity" | "discount" | "unknown-line";
    };

/**
 * Changes a pending order's quantities, removes lines and sets its one discount.
 * The seller decides quantities, so any whole number from 1 is allowed (the
 * buyer's minimums and packs apply at checkout). Each change is recorded.
 * With `seen` (the order's `updatedAt` on screen), a newer version is left alone.
 */
export async function editOrder(
  businessId: string,
  userId: string,
  orderId: string,
  input: EditInput,
  seen?: Date,
): Promise<EditOutcome> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const order = await lockOrder(tx, businessId, orderId);
    if (order.status !== "pending") return { ok: false, reason: "not-pending" };
    if (changedSince(order, seen)) return { ok: false, reason: "changed" };
    const lines = await readLines(tx, businessId, orderId);
    // The product's current minimum and pack size apply to quantities the seller
    // changes; untouched lines accept the quantity they already have.
    const result = applyEdit(
      lines.map((line) =>
        (input.quantities[line.id] ?? line.quantity) === line.quantity
          ? { ...line, minOrderQty: 1, packSize: 1 }
          : line,
      ),
      input,
      order.deliveryFee,
    );
    if (!result.ok) return { ok: false, reason: result.problem };
    if (result.lines.some((line) => line.quantity > maxLineQuantity)) {
      return { ok: false, reason: "quantity" };
    }
    const before = new Map(lines.map((line) => [line.id, line]));
    const changes: { product: string; from: number; to: number }[] = [];
    for (const line of result.lines) {
      const old = before.get(line.id)!;
      if (old.quantity === line.quantity) continue;
      changes.push({
        product: shortName(old.productName),
        from: old.quantity,
        to: line.quantity,
      });
      await tx
        .update(orderItems)
        .set({ quantity: line.quantity, lineTotal: line.unitPrice * line.quantity })
        .where(
          and(
            eq(orderItems.businessId, businessId),
            eq(orderItems.orderId, orderId),
            eq(orderItems.id, line.id),
          ),
        );
    }
    const removed = lines.filter((line) => input.removed.includes(line.id));
    if (removed.length > 0) {
      await tx.delete(orderItems).where(
        and(
          eq(orderItems.businessId, businessId),
          eq(orderItems.orderId, orderId),
          inArray(
            orderItems.id,
            removed.map((line) => line.id),
          ),
        ),
      );
    }
    await tx
      .update(orders)
      .set({
        subtotal: result.totals.subtotal,
        discount: result.totals.discount,
        total: result.totals.total,
      })
      .where(and(eq(orders.businessId, businessId), eq(orders.id, orderId)));
    const entries: { kind: OrderActivityKind; details: Record<string, unknown> }[] = [];
    if (changes.length > 0 || removed.length > 0) {
      // The totals and counts first; then as many lines by name as fit in the budget.
      const details: Record<string, unknown> = {
        total: result.totals.total,
        ...(result.totals.discount !== order.discount
          ? { discount: { from: order.discount, to: result.totals.discount } }
          : {}),
        ...(changes.length > 0 ? { changedCount: changes.length } : {}),
        ...(removed.length > 0 ? { removedCount: removed.length } : {}),
      };
      fitWithin(details, "changed", changes);
      fitWithin(
        details,
        "removed",
        removed.map((line) => ({ product: shortName(line.productName), quantity: line.quantity })),
      );
      entries.push({ kind: "edited", details });
    } else if (result.totals.discount !== order.discount) {
      // One entry per edit: entries in one transaction share a time and could swap.
      entries.push({
        kind: "discount",
        details: { from: order.discount, to: result.totals.discount },
      });
    }
    if (entries.length > 0) {
      await insertActivity(
        tx,
        entries.map((entry) => ({ businessId, orderId, actorUserId: userId, ...entry })),
      );
    }
    return { ok: true };
  });
}

export type MoveOutcome =
  { ok: true } | { ok: false; reason: "changed" | "not-allowed" | "reason" };

/** Moves the order to a new status, with the reason a decline or cancel needs. */
export async function moveOrder(
  businessId: string,
  userId: string,
  orderId: string,
  to: OrderStatus,
  reasonText = "",
  seen?: Date,
): Promise<MoveOutcome> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const order = await lockOrder(tx, businessId, orderId);
    if (!canMove(order.status, to)) return { ok: false, reason: "not-allowed" };
    if (changedSince(order, seen)) return { ok: false, reason: "changed" };
    const reason = to === "declined" || to === "cancelled" ? cleanReason(reasonText) : null;
    if ((to === "declined" || to === "cancelled") && !reason)
      return { ok: false, reason: "reason" };
    await tx
      .update(orders)
      .set({
        status: to,
        ...(to === "declined" ? { declineReason: reason } : {}),
        ...(to === "cancelled" ? { cancelReason: reason } : {}),
      })
      .where(and(eq(orders.businessId, businessId), eq(orders.id, orderId)));
    return { ok: true };
  });
}

/** Adds an internal note. Notes are never shown to the buyer. */
export async function addOrderNote(
  businessId: string,
  userId: string,
  orderId: string,
  text: string,
): Promise<boolean> {
  const note = cleanOrderText(text);
  if (note.length === 0 || note.length > maxNoteLength) return false;
  return withBusiness(businessId, userId, async ({ tx }) => {
    await lockOrder(tx, businessId, orderId);
    await insertActivity(tx, [
      { businessId, orderId, actorUserId: userId, kind: "note", details: { text: note } },
    ]);
    return true;
  });
}

/**
 * Gives the order a new link: the old one stops working everywhere (decision 0030). When the
 * order changed since `seen`, a colleague may have just replaced it, so nothing happens.
 */
export async function replaceOrderLink(
  businessId: string,
  userId: string,
  orderId: string,
  seen: Date,
): Promise<{ ok: true } | { ok: false; reason: "changed" }> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const order = await lockOrder(tx, businessId, orderId);
    if (changedSince(order, seen)) return { ok: false, reason: "changed" };
    await tx.execute(sql`select app.replace_order_link(${orderId}::uuid)`);
    return { ok: true };
  });
}

/**
 * Records that a member shared the order with the buyer, and returns what to send. The link
 * alone (`linkOnly`) can be sent for every status.
 */
export async function recordOrderShared(
  businessId: string,
  userId: string,
  orderId: string,
  { linkOnly = false } = {},
) {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const locked = await lockOrder(tx, businessId, orderId);
    const [row] = await tx
      .select({
        token: orders.token,
        status: orders.status,
        number: orders.number,
        prefix: orders.numberPrefix,
        storeName: orders.storeName,
        total: orders.total,
        phone: orders.customerPhone,
      })
      .from(orders)
      .where(and(eq(orders.businessId, businessId), eq(orders.id, orderId)));
    // No number to send to once the customer's details were deleted.
    if (!(linkOnly || orderActions(locked.status).includes("share")) || !row!.phone) {
      throw new OrderNotShareableError();
    }
    await insertActivity(tx, [
      {
        businessId,
        orderId,
        actorUserId: userId,
        kind: "shared",
        details: { status: row!.status },
      },
    ]);
    return { ...row!, number: formatOrderNumber(row!.prefix, row!.number) };
  });
}

/** The number and status of one order, for pages that link to it (bills). Members. */
export async function getOrderSummary(businessId: string, userId: string, orderId: string) {
  if (!uuidPattern.test(orderId)) return null;
  return withBusiness(businessId, userId, async ({ tx }) => {
    const [row] = await tx
      .select({ status: orders.status, number: orders.number, prefix: orders.numberPrefix })
      .from(orders)
      .where(and(eq(orders.businessId, businessId), eq(orders.id, orderId)));
    return row
      ? { id: orderId, status: row.status, number: formatOrderNumber(row.prefix, row.number) }
      : null;
  });
}

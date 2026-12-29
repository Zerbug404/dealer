"use client";

import { Check, Copy, FileText } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Component,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
} from "react";
import { cn } from "@/lib/cn";
import { whatsappUrl } from "@/lib/demo";
import { formatMoney } from "@/lib/money";
import { issueBillAction } from "@/modules/billing/actions";
import { markOrderPaidAction } from "@/modules/billing/payment-actions";
import { paymentMethodLabels } from "@/modules/billing/payment-input";
import { paymentMethods, type PaymentMethod } from "@/modules/billing/schema";
import {
  addOrderNoteAction,
  moveOrderAction,
  type PanelResult,
  replaceOrderLinkAction,
  shareNewLinkAction,
  shareOrderAction,
} from "@/modules/orders/panel-actions";
import { savedQuantity } from "@/modules/catalog/units";
import {
  maxNoteLength,
  maxReasonLength,
  orderActions,
  type OrderStatus,
} from "@/modules/orders/rules";
import { Badge } from "@/ui/badge";
import { Button, buttonClasses } from "@/ui/button";
import { Dialog, SidePanelContent } from "@/ui/dialog";
import { Field } from "@/ui/field";
import { Textarea } from "@/ui/input";
import { Select } from "@/ui/select";
import { Skeleton } from "@/ui/skeleton";
import { WhatsAppMark } from "@/ui/whatsapp-mark";
import { useToast } from "@/ui/toast";
import { OrderStatusBadge } from "../../../order-status-badge";
import { DeleteDetails } from "../delete-details";
import { OrderEditor } from "./order-editor";
import { ReplaceLink } from "./replace-link";

export type PanelLine = {
  id: string;
  productName: string;
  variantLabel: string;
  sku: string;
  unitPrice: number;
  quantity: number;
  unit: string | null;
  lineTotal: number;
  /** The product's current minimum order and pack size, for a changed quantity. */
  minOrderQty: number;
  packSize: number;
};

export type PanelActivity = { id: string; text: string; detail: string | null; when: string };

export type PanelOrder = {
  id: string;
  number: string;
  status: OrderStatus;
  /** Sent back with a change, which is refused when the order is newer than this. */
  version: string;
  placed: string;
  source: "guest" | "business";
  /** An approved trade list priced the order (stored on the order). */
  approvedBuyer: boolean;
  /** The guest's orders, for an owner who may delete their details; null otherwise. */
  guest: { orders: number; openOrders: number } | null;
  customerName: string;
  customerPhone: string;
  /** Null once the customer's details were deleted. */
  customerWhatsapp: string | null;
  shopName: string | null;
  method: "pickup" | "delivery";
  address: string | null;
  note: string | null;
  priceListName: string;
  subtotal: number;
  deliveryFee: number;
  discount: number;
  total: number;
  reason: string | null;
  lines: PanelLine[];
  activity: PanelActivity[];
  /** The order's bill, once issued. */
  bill: {
    id: string;
    number: string;
    status: string;
    voided: boolean;
    /** What is still owed, in cents; Mark paid records it as one payment. */
    balance: number;
  } | null;
  /** What the business calls bills: "Bill" or "Invoice", and in a sentence. */
  billName: { title: string; word: string };
};

type Tab = "items" | "activity" | "customer";
const tabLabels: Record<Tab, string> = {
  items: "Items",
  activity: "Notes and activity",
  customer: "Customer",
};

function Amount({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div
      className={cn(
        "flex justify-between gap-4",
        strong
          ? "-mx-3 rounded-md bg-brand-50 px-3 py-2 text-body-lg font-semibold text-text"
          : "text-text-secondary",
      )}
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function Row({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-small text-text-secondary">{term}</dt>
      <dd className="text-body break-words whitespace-pre-line text-text">{children}</dd>
    </div>
  );
}

function CopyNumber({ number }: { number: string }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={`Copy order number ${number}`}
      className="inline-flex size-touch items-center justify-center rounded-md text-text-secondary hover:bg-muted hover:text-text sm:size-10"
      onClick={async () => {
        const ok = await navigator.clipboard.writeText(number).then(
          () => true,
          () => false,
        );
        if (!ok) {
          toast({ tone: "error", title: "The number could not be copied." });
          return;
        }
        toast({ tone: "success", title: `Copied ${number}` });
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? (
        <Check aria-hidden className="size-4" strokeWidth={1.5} />
      ) : (
        <Copy aria-hidden className="size-4" strokeWidth={1.5} />
      )}
    </button>
  );
}

type Move = "confirmed" | "declined" | "completed" | "cancelled";
type Busy = Move | "share" | "link" | "new-link" | "note" | "bill" | "paid" | null;

const movedWords: Record<Move, string> = {
  confirmed: "confirmed",
  declined: "declined",
  completed: "completed",
  cancelled: "cancelled",
};

/** The seller's order panel: details, the actions for the current status, notes. */
export function OrderPanel({
  slug,
  order,
  closeHref,
}: {
  slug: string;
  order: PanelOrder;
  closeHref: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("items");
  const [asking, setAsking] = useState<"declined" | "cancelled" | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [pending, startTransition] = useTransition();
  const tabIds = useId();
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const titleRef = useRef<HTMLSpanElement>(null);
  const openerId = useRef<string | null>(null);
  const actions = orderActions(order.status);
  const close = () => router.replace(closeHref, { scroll: false });
  // Loads the order again. Until the new version is on screen nothing else can be sent:
  // a change made against the old one is refused as "This order changed".
  const [refreshing, startRefresh] = useTransition();
  const refresh = (also?: () => void) =>
    startRefresh(() => {
      also?.();
      router.refresh();
    });
  const working = pending || refreshing || busy !== null;

  // After the order moves on, focus its title so the new footer reads in order.
  const shownStatus = useRef(order.status);
  useEffect(() => {
    if (shownStatus.current === order.status) return;
    shownStatus.current = order.status;
    titleRef.current?.focus();
  }, [order.status]);

  // After a saved edit, focus returns to the button that opened the form.
  const focusEdit = useRef(false);
  useEffect(() => {
    if (editing || !focusEdit.current) return;
    focusEdit.current = false;
    document.getElementById("order-edit")?.focus();
  }, [editing]);

  const closeReason = () => {
    setAsking(null);
    setReason("");
    setReasonError(null);
    const opener = openerId.current;
    // The footer re-renders first; then return focus to the button that opened the form.
    requestAnimationFrame(() => (opener ? document.getElementById(opener)?.focus() : null));
  };

  const askReason = (kind: "declined" | "cancelled", id: string) => {
    openerId.current = id;
    setAsking(kind);
  };

  /** The order changed elsewhere: say so, close any form and show the latest version. */
  const conflicted = (result: PanelResult | null) => {
    if (result && !result.ok && result.code === "conflict") {
      toast({ tone: "error", title: result.error });
      setAsking(null);
      setReason("");
      setReasonError(null);
      setEditing(false);
      refresh();
      return true;
    }
    return false;
  };

  const run = (kind: Exclude<Busy, null>, work: () => Promise<void>) => {
    if (working) return;
    setBusy(kind);
    startTransition(async () => {
      try {
        await work();
      } finally {
        setBusy(null);
      }
    });
  };

  const move = (to: Move) =>
    run(to, async () => {
      const result = await moveOrderAction(slug, order.id, to, reason, order.version).catch(
        () => null,
      );
      if (conflicted(result)) return;
      if (!result?.ok) {
        const error = result?.error ?? "The order could not be saved. Try again.";
        if (asking && result?.code === "field") {
          setReasonError(error);
          reasonRef.current?.focus();
        } else toast({ tone: "error", title: error });
        return;
      }
      toast({ tone: "success", title: `Order ${order.number} ${movedWords[to]}` });
      setAsking(null);
      setReason("");
      setReasonError(null);
      refresh();
    });

  // Set once this member replaced the link, to offer sending the new one.
  const [linkReplaced, setLinkReplaced] = useState(false);
  const replaceLink = (done: (error: string | null) => void) =>
    run("link", async () => {
      const result = await replaceOrderLinkAction(slug, order.id, order.version).catch(() => null);
      if (result && !result.ok && result.code === "conflict") done(null);
      if (conflicted(result)) return;
      if (!result?.ok) {
        done(result?.error ?? "The link was not replaced. Check your connection and try again.");
        return;
      }
      done(null);
      setLinkReplaced(true);
      toast({ tone: "success", title: `Link of order ${order.number} replaced` });
      refresh();
    });

  const share = (kind: "share" | "new-link" = "share") => {
    if (working) return;
    // Opened during the tap so the browser allows it; pointed at WhatsApp once ready.
    const whatsapp = window.open("", "_blank");
    if (whatsapp) whatsapp.opener = null;
    run(kind, async () => {
      const send = kind === "share" ? shareOrderAction : shareNewLinkAction;
      const result = await send(slug, order.id).catch(() => null);
      if (!result?.ok) {
        whatsapp?.close();
        if (result && result.code === "conflict") {
          conflicted({ ok: false, error: result.error, code: "conflict" });
          return;
        }
        toast({ tone: "error", title: result?.error ?? "WhatsApp could not open. Try again." });
        return;
      }
      if (whatsapp) whatsapp.location.href = result.url;
      else window.location.href = result.url;
      refresh();
    });
  };

  const generateBill = () =>
    run("bill", async () => {
      const result = await issueBillAction(slug, order.id).catch(() => null);
      if (!result?.ok) {
        toast({
          tone: "error",
          title: result?.error ?? `The ${order.billName.word} could not be issued. Try again.`,
        });
        refresh();
        return;
      }
      router.push(`/w/${slug}/bills/${result.billId}`);
    });

  const markPaid = () =>
    run("paid", async () => {
      const result = await markOrderPaidAction(slug, order.id, method, order.bill?.balance).catch(
        () => null,
      );
      if (!result?.ok) {
        toast({ tone: "error", title: result?.error ?? "The payment was not saved. Try again." });
        refresh();
        return;
      }
      setPaying(false);
      toast({ tone: "success", title: `${order.billName.title} ${order.bill?.number} paid` });
      refresh();
      // Mark paid is gone once the bill is paid: keep focus in the bill block.
      requestAnimationFrame(() => document.getElementById("order-view-bill")?.focus());
    });

  const canBill = order.status === "confirmed" || order.status === "completed";

  const addNote = () =>
    run("note", async () => {
      const result = await addOrderNoteAction(slug, order.id, note).catch(() => null);
      if (conflicted(result)) return;
      if (!result?.ok) {
        setNoteError(result?.error ?? "The note could not be saved. Try again.");
        noteRef.current?.focus();
        return;
      }
      setNote("");
      setNoteError(null);
      toast({ tone: "success", title: "Note added" });
      refresh();
    });

  const canEdit = actions.includes("edit");
  const footer = editing ? null : asking ? (
    <div className="flex w-full flex-col gap-3">
      <div className="flex flex-col gap-2">
        <label htmlFor="order-reason" className="text-body font-medium text-text">
          {asking === "declined" ? "Why are you declining?" : "Why are you cancelling?"}
        </label>
        <Textarea
          id="order-reason"
          ref={reasonRef}
          rows={2}
          value={reason}
          maxLength={maxReasonLength}
          aria-invalid={reasonError ? true : undefined}
          aria-describedby="order-reason-message"
          onChange={(event) => setReason(event.target.value)}
          autoFocus
        />
        <p
          id="order-reason-message"
          className={cn("text-small", reasonError ? "text-danger" : "text-text-secondary")}
        >
          {reasonError ?? "The buyer sees this on their order page."}
        </p>
      </div>
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          aria-disabled={working || undefined}
          onClick={() => (working ? null : closeReason())}
        >
          Keep order
        </Button>
        <Button
          variant="danger"
          aria-disabled={working || undefined}
          aria-busy={busy === asking || undefined}
          onClick={() => move(asking)}
        >
          {busy === asking
            ? asking === "declined"
              ? "Declining"
              : "Cancelling"
            : asking === "declined"
              ? "Decline order"
              : "Cancel order"}
        </Button>
      </div>
    </div>
  ) : actions.length > 0 ? (
    <>
      {actions.includes("decline") ? (
        <Button
          id="order-decline"
          variant="secondary"
          aria-disabled={working || undefined}
          onClick={() => (working ? null : askReason("declined", "order-decline"))}
        >
          Decline
        </Button>
      ) : null}
      {actions.includes("cancel") ? (
        <Button
          id="order-cancel"
          variant="ghost"
          aria-disabled={working || undefined}
          onClick={() => (working ? null : askReason("cancelled", "order-cancel"))}
        >
          Cancel order
        </Button>
      ) : null}
      {actions.includes("complete") ? (
        <Button
          variant="secondary"
          aria-disabled={working || undefined}
          aria-busy={busy === "completed" || undefined}
          onClick={() => move("completed")}
        >
          {busy === "completed" ? "Saving" : "Mark completed"}
        </Button>
      ) : null}
      {actions.includes("confirm") ? (
        <Button
          aria-disabled={working || undefined}
          aria-busy={busy === "confirmed" || undefined}
          onClick={() => move("confirmed")}
        >
          {busy === "confirmed" ? "Confirming" : "Confirm order"}
        </Button>
      ) : null}
      {actions.includes("share") && order.customerWhatsapp ? (
        <Button
          aria-disabled={working || undefined}
          aria-busy={busy === "share" || undefined}
          onClick={() => share()}
        >
          <WhatsAppMark />
          {busy === "share" ? "Opening WhatsApp" : "Send on WhatsApp"}
        </Button>
      ) : null}
    </>
  ) : null;

  return (
    <Dialog open onOpenChange={(open) => (open ? null : close())}>
      <SidePanelContent
        title={
          <span ref={titleRef} id="order-title" tabIndex={-1} className="outline-none">
            Order <span className="font-mono">{order.number}</span>
          </span>
        }
        titleAction={
          <>
            <CopyNumber number={order.number} />
            <OrderStatusBadge status={order.status} />
          </>
        }
        onOpenAutoFocus={(event) => {
          // Start on the title, not the copy button, so the order reads from the top.
          event.preventDefault();
          titleRef.current?.focus();
        }}
        description={`${order.placed} · ${order.source === "business" ? "Business order" : "Guest order"}`}
        footer={footer}
      >
        <div className="flex flex-col gap-5">
          {order.reason ? (
            <p className="rounded-md bg-muted px-4 py-3 text-body text-text">
              <span className="font-medium">Reason: </span>
              {order.reason}
            </p>
          ) : null}

          <div className="flex flex-col gap-1 rounded-lg border border-border p-4">
            <p className="text-body font-medium text-text">{order.customerName}</p>
            {order.shopName ? (
              <p className="text-small text-text-secondary">{order.shopName}</p>
            ) : null}
            {order.customerWhatsapp ? (
              <a
                href={whatsappUrl(order.customerPhone)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-touch items-center gap-2 self-start text-body text-accent underline-offset-4 hover:underline sm:min-h-0"
              >
                <WhatsAppMark className="size-4" />
                {order.customerWhatsapp}
              </a>
            ) : null}
            <div className="flex flex-wrap items-center gap-2 text-small text-text-secondary">
              <span>Price list: {order.priceListName}</span>
              {order.approvedBuyer ? <Badge tone="brand">Approved buyer</Badge> : null}
            </div>
          </div>

          {order.bill ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4">
              <div className="flex min-w-0 flex-col">
                <p className="text-body font-medium text-text">
                  {order.billName.title} <span className="font-mono">{order.bill.number}</span>
                </p>
                <p className="text-small text-text-secondary">
                  {order.bill.voided ? "Void" : order.bill.status}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {!order.bill.voided && order.bill.balance > 0 && !paying ? (
                  <Button
                    id="order-mark-paid"
                    variant="ghost"
                    aria-disabled={working || undefined}
                    onClick={() => (working ? null : setPaying(true))}
                  >
                    Mark paid
                  </Button>
                ) : null}
                <Link
                  id="order-view-bill"
                  href={`/w/${slug}/bills/${order.bill.id}`}
                  className={buttonClasses({ variant: "secondary" })}
                >
                  <FileText aria-hidden className="size-4" strokeWidth={1.5} />
                  View {order.billName.word}
                </Link>
              </div>
              {paying ? (
                <div className="flex w-full flex-col gap-3 border-t border-border pt-3">
                  <p className="text-body text-text">
                    Record the balance of {formatMoney(order.bill.balance)} as paid today.
                  </p>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                    <Field id="order-paid-method" label="Method" className="sm:w-48">
                      <Select
                        value={method}
                        onChange={(event) => setMethod(event.target.value as PaymentMethod)}
                        autoFocus
                      >
                        {paymentMethods.map((item) => (
                          <option key={item} value={item}>
                            {paymentMethodLabels[item]}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <div className="flex flex-col-reverse gap-3 sm:flex-row">
                      <Button
                        variant="ghost"
                        aria-disabled={working || undefined}
                        onClick={() => {
                          if (working) return;
                          setPaying(false);
                          requestAnimationFrame(() =>
                            document.getElementById("order-mark-paid")?.focus(),
                          );
                        }}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="secondary"
                        aria-disabled={working || undefined}
                        aria-busy={busy === "paid" || undefined}
                        onClick={markPaid}
                      >
                        {busy === "paid" ? "Saving" : "Mark paid"}
                      </Button>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          ) : canBill ? (
            <Button
              variant="secondary"
              className="self-start"
              aria-disabled={working || undefined}
              aria-busy={busy === "bill" || undefined}
              onClick={generateBill}
            >
              <FileText aria-hidden className="size-4" strokeWidth={1.5} />
              {busy === "bill" ? "Issuing" : `Generate ${order.billName.word}`}
            </Button>
          ) : null}

          <div
            role="tablist"
            aria-label="Order details"
            className="flex gap-1 border-b border-border"
          >
            {(Object.keys(tabLabels) as Tab[]).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={`${tabIds}-${key}-tab`}
                aria-selected={tab === key}
                aria-controls={`${tabIds}-${key}`}
                tabIndex={tab === key ? 0 : -1}
                onClick={() => setTab(key)}
                onKeyDown={(event) => {
                  const keys = Object.keys(tabLabels) as Tab[];
                  const index = keys.indexOf(tab);
                  const next =
                    event.key === "ArrowRight"
                      ? keys[(index + 1) % keys.length]
                      : event.key === "ArrowLeft"
                        ? keys[(index + keys.length - 1) % keys.length]
                        : event.key === "Home"
                          ? keys[0]
                          : event.key === "End"
                            ? keys[keys.length - 1]
                            : null;
                  if (!next) return;
                  event.preventDefault();
                  setTab(next);
                  document.getElementById(`${tabIds}-${next}-tab`)?.focus();
                }}
                className={cn(
                  "-mb-px inline-flex min-h-touch items-center border-b-2 px-3 text-body font-medium",
                  tab === key
                    ? "border-brand-600 text-text"
                    : "border-transparent text-text-secondary hover:text-text",
                )}
              >
                {tabLabels[key]}
              </button>
            ))}
          </div>

          <div
            role="tabpanel"
            id={`${tabIds}-items`}
            aria-labelledby={`${tabIds}-items-tab`}
            hidden={tab !== "items"}
            tabIndex={0}
            className="flex flex-col gap-4 outline-none"
          >
            {editing ? (
              <OrderEditor
                slug={slug}
                orderId={order.id}
                orderNumber={order.number}
                version={order.version}
                refreshing={refreshing}
                lines={order.lines}
                deliveryFee={order.method === "delivery" ? order.deliveryFee : 0}
                discount={order.discount}
                onClose={() => {
                  setEditing(false);
                  requestAnimationFrame(() => document.getElementById("order-edit")?.focus());
                }}
                onSaved={() => {
                  focusEdit.current = true;
                  // The form closes together with the new totals, never on the old ones.
                  refresh(() => setEditing(false));
                }}
                onConflict={conflicted}
              />
            ) : (
              <>
                {canEdit ? (
                  <Button
                    id="order-edit"
                    variant="secondary"
                    className="self-start"
                    aria-disabled={working || asking !== null || undefined}
                    onClick={() => (working || asking ? null : setEditing(true))}
                  >
                    Edit items
                  </Button>
                ) : null}
                <ul className="flex flex-col divide-y divide-border">
                  {order.lines.map((line) => (
                    <li key={line.id} className="flex items-start justify-between gap-4 py-3">
                      <div className="flex min-w-0 flex-col">
                        <span className="text-body text-text">{line.productName}</span>
                        <span className="text-small text-text-secondary">
                          {[line.variantLabel, line.sku].filter(Boolean).join(" · ")}
                        </span>
                        <span className="text-small text-text-secondary tabular-nums">
                          {savedQuantity(line.quantity, line.unit)} × {formatMoney(line.unitPrice)}
                        </span>
                      </div>
                      <span className="shrink-0 text-body font-medium text-text tabular-nums">
                        {formatMoney(line.lineTotal)}
                      </span>
                    </li>
                  ))}
                </ul>
                <dl className="flex flex-col gap-2 text-body">
                  <Amount label="Subtotal" value={formatMoney(order.subtotal)} />
                  {order.method === "delivery" ? (
                    <Amount
                      label="Delivery"
                      value={order.deliveryFee === 0 ? "Free" : formatMoney(order.deliveryFee)}
                    />
                  ) : null}
                  {order.discount > 0 ? (
                    <Amount label="Discount" value={`−${formatMoney(order.discount)}`} />
                  ) : null}
                  <Amount label="Total" value={formatMoney(order.total)} strong />
                </dl>
              </>
            )}
          </div>

          <div
            role="tabpanel"
            id={`${tabIds}-activity`}
            aria-labelledby={`${tabIds}-activity-tab`}
            hidden={tab !== "activity"}
            tabIndex={0}
            className="flex flex-col gap-4 outline-none"
          >
            <>
              <div className="flex flex-col gap-2">
                <label htmlFor="order-note" className="text-body font-medium text-text">
                  Add a note
                </label>
                <Textarea
                  id="order-note"
                  ref={noteRef}
                  rows={3}
                  value={note}
                  maxLength={maxNoteLength}
                  aria-invalid={noteError ? true : undefined}
                  aria-describedby="order-note-message"
                  onChange={(event) => setNote(event.target.value)}
                />
                <p
                  id="order-note-message"
                  className={cn("text-small", noteError ? "text-danger" : "text-text-secondary")}
                >
                  {noteError ?? "Only your team sees notes."}
                </p>
                <Button
                  variant="secondary"
                  className="self-start"
                  aria-disabled={working || undefined}
                  aria-busy={busy === "note" || undefined}
                  onClick={addNote}
                >
                  {busy === "note" ? "Adding note" : "Add note"}
                </Button>
              </div>
              <ol className="flex flex-col gap-4 border-t border-border pt-4">
                {[...order.activity].reverse().map((entry) => (
                  <li key={entry.id} className="flex flex-col gap-1">
                    <span className="text-body text-text">{entry.text}</span>
                    {entry.detail ? (
                      <span className="text-body break-words whitespace-pre-line text-text-secondary">
                        {entry.detail}
                      </span>
                    ) : null}
                    <span className="text-small text-text-secondary">{entry.when}</span>
                  </li>
                ))}
              </ol>
            </>
          </div>

          <div
            role="tabpanel"
            id={`${tabIds}-customer`}
            aria-labelledby={`${tabIds}-customer-tab`}
            hidden={tab !== "customer"}
            tabIndex={0}
            className="flex flex-col gap-4 outline-none"
          >
            <dl className="flex flex-col gap-4">
              <Row term="Name">{order.customerName}</Row>
              {order.customerWhatsapp ? <Row term="WhatsApp">{order.customerWhatsapp}</Row> : null}
              {order.shopName ? <Row term="Shop">{order.shopName}</Row> : null}
              <Row term="Type">{order.source === "business" ? "Business" : "Guest"}</Row>
              <Row term="Price list">{order.priceListName}</Row>
              <Row term={order.method === "delivery" ? "Deliver to" : "Pickup"}>
                {order.method === "delivery"
                  ? (order.address ?? "Address deleted")
                  : "From your store"}
              </Row>
              {order.note ? <Row term="Buyer's note">{order.note}</Row> : null}
            </dl>
            <div className="flex flex-col items-start gap-3 border-t border-border pt-4">
              <div className="flex flex-col gap-1">
                <h3 className="text-body font-medium text-text">Order link</h3>
                <p className="text-body text-text-secondary">
                  {!linkReplaced
                    ? "Replace the link if it reached someone who should not have it."
                    : order.customerWhatsapp
                      ? "The old link stopped working. Send the buyer the new one."
                      : "The old link stopped working."}
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                {linkReplaced && order.customerWhatsapp ? (
                  <Button
                    variant="secondary"
                    aria-disabled={working || undefined}
                    aria-busy={busy === "new-link" || undefined}
                    onClick={() => share("new-link")}
                  >
                    <WhatsAppMark />
                    {busy === "new-link" ? "Opening WhatsApp" : "Send new link on WhatsApp"}
                  </Button>
                ) : null}
                <ReplaceLink working={working} busy={busy === "link"} onReplace={replaceLink} />
              </div>
            </div>
            {order.guest && order.customerWhatsapp ? (
              <div className="border-t border-border pt-4">
                <div className="-ml-4">
                  <DeleteDetails
                    slug={slug}
                    name={order.customerName}
                    phone={order.customerPhone}
                    whatsapp={order.customerWhatsapp}
                    orders={order.guest.orders}
                    openOrders={order.guest.openOrders}
                    focusId="order-title"
                  />
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </SidePanelContent>
    </Dialog>
  );
}

/** The panel frame while an order loads, or when it cannot be shown. */
function PanelFrame({
  closeHref,
  title,
  children,
}: {
  closeHref: string;
  title: string;
  children: ReactNode;
}) {
  const router = useRouter();
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : router.replace(closeHref, { scroll: false }))}
    >
      <SidePanelContent title={title}>{children}</SidePanelContent>
    </Dialog>
  );
}

export function OrderPanelSkeleton({ closeHref }: { closeHref: string }) {
  return (
    <PanelFrame closeHref={closeHref} title="Loading order">
      <div role="status" className="flex flex-col gap-5">
        <span className="sr-only">Loading order</span>
        <Skeleton className="h-6 w-24" />
        <Skeleton className="h-28 w-full rounded-lg" />
        <Skeleton className="h-touch w-full" />
        {[0, 1, 2].map((key) => (
          <Skeleton key={key} className="h-14 w-full" />
        ))}
      </div>
    </PanelFrame>
  );
}

export function OrderPanelNotFound({ closeHref }: { closeHref: string }) {
  return (
    <PanelFrame closeHref={closeHref} title="Order not found">
      <p className="text-body text-text-secondary">
        This order was not found. Check the link, or open the order from the list.
      </p>
    </PanelFrame>
  );
}

function PanelError({ closeHref, retry }: { closeHref: string; retry: () => void }) {
  const router = useRouter();
  return (
    <PanelFrame closeHref={closeHref} title="Order did not load">
      <div className="flex flex-col items-start gap-4">
        <p className="text-body text-text-secondary">Something went wrong loading this order.</p>
        <Button
          variant="secondary"
          onClick={() => {
            retry();
            router.refresh();
          }}
        >
          Try again
        </Button>
      </div>
    </PanelFrame>
  );
}

/** Keeps a failed order panel from taking down the orders list. */
export class OrderPanelBoundary extends Component<
  { closeHref: string; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <PanelError closeHref={this.props.closeHref} retry={() => this.setState({ failed: false })} />
    );
  }
}

"use client";

import { Check, Copy } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import {
  addOrderNoteAction,
  moveOrderAction,
  shareOrderAction,
} from "@/modules/orders/panel-actions";
import { maxReasonLength, orderActions, type OrderStatus } from "@/modules/orders/rules";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Dialog, SidePanelContent } from "@/ui/dialog";
import { Textarea } from "@/ui/input";
import { WhatsAppMark } from "@/ui/whatsapp-mark";
import { useToast } from "@/ui/toast";
import { OrderStatusBadge } from "../../../order-status-badge";

export type PanelLine = {
  id: string;
  productName: string;
  variantLabel: string;
  sku: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
};

export type PanelActivity = { id: string; text: string; detail: string | null; when: string };

export type PanelOrder = {
  id: string;
  number: string;
  status: OrderStatus;
  placed: string;
  source: "guest" | "business";
  approvedBuyer: boolean;
  customerName: string;
  customerPhone: string;
  customerWhatsapp: string;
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
          ? "rounded-md bg-brand-50 px-3 py-2 text-body-lg font-semibold text-text"
          : "px-3 text-text-secondary",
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
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={copied ? `Copied ${number}` : `Copy ${number}`}
      className="inline-flex size-touch items-center justify-center rounded-md text-text-secondary hover:bg-muted hover:text-text sm:size-10"
      onClick={async () => {
        await navigator.clipboard.writeText(number).catch(() => null);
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
  const [pending, startTransition] = useTransition();
  const tabIds = useId();
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const actions = orderActions(order.status);
  const close = () => router.replace(closeHref, { scroll: false });

  const move = (to: "confirmed" | "declined" | "completed" | "cancelled") => {
    if (pending) return;
    startTransition(async () => {
      const result = await moveOrderAction(slug, order.id, to, reason).catch(() => null);
      if (!result?.ok) {
        const error = result?.error ?? "The order could not be saved. Try again.";
        if (asking) {
          setReasonError(error);
          reasonRef.current?.focus();
        } else toast({ tone: "error", title: error });
        return;
      }
      const done = {
        confirmed: "confirmed",
        declined: "declined",
        completed: "completed",
        cancelled: "cancelled",
      }[to];
      toast({ tone: "success", title: `Order ${order.number} ${done}` });
      setAsking(null);
      setReason("");
      setReasonError(null);
      router.refresh();
    });
  };

  const share = () => {
    if (pending) return;
    // Opened during the tap so the browser allows it; pointed at WhatsApp once ready.
    const whatsapp = window.open("", "_blank");
    if (whatsapp) whatsapp.opener = null;
    startTransition(async () => {
      const result = await shareOrderAction(slug, order.id).catch(() => null);
      if (!result?.ok) {
        whatsapp?.close();
        toast({ tone: "error", title: result?.error ?? "WhatsApp could not open. Try again." });
        return;
      }
      if (whatsapp) whatsapp.location.href = result.url;
      else window.location.href = result.url;
      router.refresh();
    });
  };

  const addNote = () => {
    if (pending) return;
    startTransition(async () => {
      const result = await addOrderNoteAction(slug, order.id, note).catch(() => null);
      if (!result?.ok) {
        setNoteError(result?.error ?? "The note could not be saved. Try again.");
        return;
      }
      setNote("");
      setNoteError(null);
      router.refresh();
    });
  };

  const footer = asking ? (
    <div className="flex w-full flex-col gap-3">
      <div className="flex flex-col gap-2">
        <label htmlFor="order-reason" className="text-body font-medium text-text">
          {asking === "declined" ? "Why are you declining?" : "Why are you cancelling?"}
        </label>
        <Textarea
          id="order-reason"
          ref={reasonRef}
          rows={3}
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
          onClick={() => {
            setAsking(null);
            setReasonError(null);
          }}
        >
          Keep order
        </Button>
        <Button variant="danger" aria-disabled={pending || undefined} onClick={() => move(asking)}>
          {asking === "declined" ? "Decline order" : "Cancel order"}
        </Button>
      </div>
    </div>
  ) : actions.length > 0 ? (
    <>
      {actions.includes("decline") ? (
        <Button variant="secondary" onClick={() => setAsking("declined")}>
          Decline
        </Button>
      ) : null}
      {actions.includes("cancel") ? (
        <Button variant="ghost" onClick={() => setAsking("cancelled")}>
          Cancel order
        </Button>
      ) : null}
      {actions.includes("complete") ? (
        <Button
          variant="secondary"
          aria-disabled={pending || undefined}
          onClick={() => move("completed")}
        >
          Mark completed
        </Button>
      ) : null}
      {actions.includes("confirm") ? (
        <Button aria-disabled={pending || undefined} onClick={() => move("confirmed")}>
          Confirm order
        </Button>
      ) : null}
      {actions.includes("share") ? (
        <Button aria-disabled={pending || undefined} onClick={share}>
          <WhatsAppMark />
          Send on WhatsApp
        </Button>
      ) : null}
    </>
  ) : null;

  return (
    <Dialog open onOpenChange={(open) => (open ? null : close())}>
      <SidePanelContent
        title={
          <span className="flex items-center gap-1">
            Order <span className="font-mono">{order.number}</span>
            <CopyNumber number={order.number} />
          </span>
        }
        description={`${order.placed} · ${order.source === "business" ? "Business order" : "Guest order"}`}
        footer={footer}
      >
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <OrderStatusBadge status={order.status} />
            {order.approvedBuyer ? <Badge tone="brand">Approved buyer</Badge> : null}
          </div>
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
            <a
              href={`https://wa.me/${order.customerPhone}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-touch items-center gap-2 self-start text-body text-accent underline-offset-4 hover:underline sm:min-h-0"
            >
              <WhatsAppMark className="size-4" />
              {order.customerWhatsapp}
            </a>
          </div>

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
            id={`${tabIds}-${tab}`}
            aria-labelledby={`${tabIds}-${tab}-tab`}
            tabIndex={0}
            className="flex flex-col gap-4 outline-none"
          >
            {tab === "items" ? (
              <>
                <ul className="flex flex-col divide-y divide-border">
                  {order.lines.map((line) => (
                    <li key={line.id} className="flex items-start justify-between gap-4 py-3">
                      <div className="flex min-w-0 flex-col">
                        <span className="text-body text-text">{line.productName}</span>
                        <span className="text-small text-text-secondary">
                          {[line.variantLabel, line.sku].filter(Boolean).join(" · ")}
                        </span>
                        <span className="text-small text-text-secondary tabular-nums">
                          {line.quantity} × {formatMoney(line.unitPrice)}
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
            ) : null}

            {tab === "activity" ? (
              <>
                <div className="flex flex-col gap-2">
                  <label htmlFor="order-note" className="text-body font-medium text-text">
                    Add a note
                  </label>
                  <Textarea
                    id="order-note"
                    rows={3}
                    value={note}
                    maxLength={1000}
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
                    aria-disabled={pending || undefined}
                    onClick={addNote}
                  >
                    Add note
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
            ) : null}

            {tab === "customer" ? (
              <dl className="flex flex-col gap-4">
                <Row term="Name">{order.customerName}</Row>
                <Row term="WhatsApp">{order.customerWhatsapp}</Row>
                {order.shopName ? <Row term="Shop">{order.shopName}</Row> : null}
                <Row term="Type">{order.source === "business" ? "Business" : "Guest"}</Row>
                <Row term="Price list">{order.priceListName}</Row>
                <Row term={order.method === "delivery" ? "Deliver to" : "Pickup"}>
                  {order.method === "delivery" ? order.address : "From your store"}
                </Row>
                {order.note ? <Row term="Buyer's note">{order.note}</Row> : null}
              </dl>
            ) : null}
          </div>
        </div>
      </SidePanelContent>
    </Dialog>
  );
}

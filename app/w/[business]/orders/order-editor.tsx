"use client";

import { Trash2, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import { formatMoney, parseMoney } from "@/lib/money";
import { editOrderAction, type PanelResult } from "@/modules/orders/panel-actions";
import { maxLineQuantity } from "@/modules/orders/rules";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";
import { useToast } from "@/ui/toast";
import type { PanelLine } from "./order-panel";

/** Whole quantities from 1 to the line limit; null for anything else. */
function readQuantity(text: string): number | null {
  if (!/^\d{1,6}$/.test(text.trim())) return null;
  const quantity = Number(text.trim());
  return quantity >= 1 && quantity <= maxLineQuantity ? quantity : null;
}

/**
 * Edits a pending order: quantities, removed lines and the one discount. Prices stay
 * as the buyer saw them; the server checks everything again with the order locked.
 */
export function OrderEditor({
  slug,
  orderId,
  orderNumber,
  lines,
  deliveryFee,
  discount: savedDiscount,
  onClose,
  onConflict,
}: {
  slug: string;
  orderId: string;
  orderNumber: string;
  lines: PanelLine[];
  deliveryFee: number;
  discount: number;
  onClose: () => void;
  onConflict: (result: PanelResult) => boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const ids = useId();
  const [quantities, setQuantities] = useState<Record<string, string>>(() =>
    Object.fromEntries(lines.map((line) => [line.id, String(line.quantity)])),
  );
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [discountText, setDiscountText] = useState(
    savedDiscount > 0 ? String(savedDiscount / 100) : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const alertRef = useRef<HTMLParagraphElement>(null);

  const kept = lines.filter((line) => !removed.has(line.id));
  const parsed = kept.map((line) => ({ line, quantity: readQuantity(quantities[line.id] ?? "") }));
  const quantitiesValid = parsed.every((entry) => entry.quantity !== null);
  const subtotal = quantitiesValid
    ? parsed.reduce((sum, { line, quantity }) => sum + line.unitPrice * quantity!, 0)
    : null;
  const discount = discountText.trim() === "" ? 0 : parseMoney(discountText);

  const fail = (message: string) => {
    setError(message);
    requestAnimationFrame(() => alertRef.current?.focus());
  };

  const save = () => {
    if (saving) return;
    if (kept.length === 0) return fail("An order needs at least one item. Decline it instead.");
    if (!quantitiesValid) {
      return fail(`Enter whole quantities from 1 to ${maxLineQuantity.toLocaleString("en")}.`);
    }
    if (discount === null) return fail("Enter the discount as an amount, such as 500.");
    if (subtotal !== null && discount > subtotal) {
      return fail("The discount cannot be more than the subtotal.");
    }
    const changed = Object.fromEntries(
      parsed
        .filter(({ line, quantity }) => quantity !== line.quantity)
        .map(({ line, quantity }) => [line.id, quantity!]),
    );
    startSaving(async () => {
      const result = await editOrderAction(slug, orderId, {
        quantities: changed,
        removed: [...removed],
        discount,
      }).catch(() => null);
      if (result && onConflict(result)) return;
      if (!result?.ok) return fail(result?.error ?? "The changes could not be saved. Try again.");
      toast({ tone: "success", title: `Order ${orderNumber} updated` });
      onClose();
      router.refresh();
    });
  };

  return (
    <form
      className="flex flex-col gap-4"
      aria-label={`Edit order ${orderNumber}`}
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      {error ? (
        <p
          ref={alertRef}
          role="alert"
          tabIndex={-1}
          className="rounded-md bg-danger-bg px-4 py-3 text-body text-danger outline-none"
        >
          {error}
        </p>
      ) : null}
      <ul className="flex flex-col divide-y divide-border">
        {lines.map((line) => {
          const gone = removed.has(line.id);
          const quantityId = `${ids}-${line.id}`;
          const quantity = readQuantity(quantities[line.id] ?? "");
          return (
            <li key={line.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-end">
              <div className="flex min-w-0 flex-1 flex-col">
                <span
                  className={cn("text-body text-text", gone && "text-text-secondary line-through")}
                >
                  {line.productName}
                </span>
                <span className="text-small text-text-secondary">
                  {[line.variantLabel, line.sku].filter(Boolean).join(" · ")}
                </span>
                <span className="text-small text-text-secondary tabular-nums">
                  {formatMoney(line.unitPrice)} each
                  {gone
                    ? " · Removed"
                    : quantity !== null
                      ? ` · ${formatMoney(line.unitPrice * quantity)}`
                      : null}
                </span>
              </div>
              <div className="flex items-end gap-2">
                {gone ? null : (
                  <div className="flex flex-col gap-1">
                    <label htmlFor={quantityId} className="text-small text-text-secondary">
                      Quantity
                    </label>
                    <div className="w-24">
                      <Input
                        id={quantityId}
                        inputMode="numeric"
                        autoComplete="off"
                        value={quantities[line.id] ?? ""}
                        aria-invalid={quantity === null ? true : undefined}
                        onChange={(event) =>
                          setQuantities((current) => ({
                            ...current,
                            [line.id]: event.target.value,
                          }))
                        }
                        className="text-right tabular-nums"
                      />
                    </div>
                  </div>
                )}
                <Button
                  variant="ghost"
                  aria-label={gone ? `Keep ${line.productName}` : `Remove ${line.productName}`}
                  onClick={() =>
                    setRemoved((current) => {
                      const next = new Set(current);
                      if (gone) next.delete(line.id);
                      else next.add(line.id);
                      return next;
                    })
                  }
                >
                  {gone ? (
                    <Undo2 aria-hidden strokeWidth={1.5} />
                  ) : (
                    <Trash2 aria-hidden strokeWidth={1.5} />
                  )}
                  <span className="sm:sr-only">{gone ? "Keep" : "Remove"}</span>
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      <Field
        id={`${ids}-discount`}
        label="Discount (Rs)"
        hint="One amount off the subtotal. Leave empty for none."
        className="sm:max-w-xs"
      >
        <Input
          inputMode="decimal"
          autoComplete="off"
          value={discountText}
          aria-invalid={
            discount === null || (subtotal !== null && discount > subtotal) ? true : undefined
          }
          onChange={(event) => setDiscountText(event.target.value)}
          className="tabular-nums"
        />
      </Field>

      <dl className="flex flex-col gap-2 text-body" aria-live="polite">
        <div className="flex justify-between gap-4 text-text-secondary">
          <dt>Subtotal</dt>
          <dd className="tabular-nums">
            {subtotal === null ? "Check quantities" : formatMoney(subtotal)}
          </dd>
        </div>
        {deliveryFee > 0 ? (
          <div className="flex justify-between gap-4 text-text-secondary">
            <dt>Delivery</dt>
            <dd className="tabular-nums">{formatMoney(deliveryFee)}</dd>
          </div>
        ) : null}
        {discount !== null && discount > 0 ? (
          <div className="flex justify-between gap-4 text-text-secondary">
            <dt>Discount</dt>
            <dd className="tabular-nums">−{formatMoney(discount)}</dd>
          </div>
        ) : null}
        <div className="-mx-3 flex justify-between gap-4 rounded-md bg-brand-50 px-3 py-2 text-body-lg font-semibold text-text">
          <dt>New total</dt>
          <dd className="tabular-nums">
            {subtotal === null || discount === null || discount > subtotal
              ? "Check the changes"
              : formatMoney(subtotal + deliveryFee - discount)}
          </dd>
        </div>
      </dl>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          aria-disabled={saving || undefined}
          onClick={() => (saving ? null : onClose())}
        >
          Discard changes
        </Button>
        <Button type="submit" aria-disabled={saving || undefined} aria-busy={saving || undefined}>
          {saving ? "Saving" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

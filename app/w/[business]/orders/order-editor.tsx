"use client";

import { Trash2, Undo2 } from "lucide-react";
import { useId, useRef, useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import { formatMoney, moneyForExport, parseMoney } from "@/lib/money";
import { editOrderAction, type PanelResult } from "@/modules/orders/panel-actions";
import {
  applyEdit,
  isValidQuantity,
  maxLineQuantity,
  smallestQuantity,
} from "@/modules/orders/rules";
import { isContainer, pluralUnit } from "@/modules/catalog/units";
import { perUnit } from "@/modules/storefront/price-lines";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";
import { useToast } from "@/ui/toast";
import type { PanelLine } from "./order-panel";

/** A whole number typed in a quantity field, or null. */
function readQuantity(text: string): number | null {
  return /^\d{1,6}$/.test(text.trim()) ? Number(text.trim()) : null;
}

/** "packs of 12", or "6s" for a unit that is itself a pack or box. */
function packWords({ packSize, unit }: PanelLine): string {
  return unit !== null && isContainer(unit) ? `${packSize}s` : `packs of ${packSize}`;
}

/** An untouched line keeps its quantity whatever the product's rules are now. */
const anyQuantity = { minOrderQty: 1, packSize: 1 };

/**
 * Why a line's quantity cannot be saved, or null. A changed quantity must meet the
 * product's current minimum and pack size, as the server checks.
 */
function quantityProblem(line: PanelLine, quantity: number | null): string | null {
  const rule = quantity === line.quantity ? anyQuantity : line;
  if (quantity !== null && isValidQuantity(quantity, rule)) return null;
  if (quantity === null || quantity < 1) return "Enter a whole number from 1.";
  if (quantity > maxLineQuantity) return `At most ${maxLineQuantity.toLocaleString("en")}.`;
  const smallest = smallestQuantity(line);
  if (line.packSize > 1) {
    return smallest > line.packSize
      ? `Order in ${packWords(line)}, at least ${smallest}.`
      : `Order in ${packWords(line)}.`;
  }
  return `Order at least ${smallest}.`;
}

/**
 * Edits a pending order: quantities, removed lines and the one discount. Prices stay
 * as the buyer saw them; the server checks everything again with the order locked.
 */
export function OrderEditor({
  slug,
  orderId,
  orderNumber,
  version,
  lines,
  deliveryFee,
  discount: savedDiscount,
  refreshing,
  onClose,
  onSaved,
  onConflict,
}: {
  slug: string;
  orderId: string;
  orderNumber: string;
  version: string;
  lines: PanelLine[];
  deliveryFee: number;
  discount: number;
  /** The saved order is loading; the form stays busy until it shows. */
  refreshing: boolean;
  onClose: () => void;
  onSaved: () => void;
  onConflict: (result: PanelResult) => boolean;
}) {
  const toast = useToast();
  const ids = useId();
  const [quantities, setQuantities] = useState<Record<string, string>>(() =>
    Object.fromEntries(lines.map((line) => [line.id, String(line.quantity)])),
  );
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [discountText, setDiscountText] = useState(
    savedDiscount > 0 ? moneyForExport(savedDiscount) : "",
  );
  // The version these fields were filled from, even if the page reloads behind the form.
  const [seen] = useState(version);
  const [error, setError] = useState<string | null>(null);
  const [sending, startSaving] = useTransition();
  const saving = sending || refreshing;
  const alertRef = useRef<HTMLParagraphElement>(null);

  const entered = lines.map((line) => ({
    line,
    gone: removed.has(line.id),
    quantity: readQuantity(quantities[line.id] ?? ""),
  }));
  const problems = new Map(
    entered.flatMap(({ line, gone, quantity }) => {
      const problem = gone ? null : quantityProblem(line, quantity);
      return problem ? [[line.id, problem] as const] : [];
    }),
  );
  const discount = discountText.trim() === "" ? 0 : parseMoney(discountText);
  const changed: Record<string, number> = Object.fromEntries(
    entered
      .filter(
        ({ line, gone, quantity }) => !gone && quantity !== null && quantity !== line.quantity,
      )
      .map(({ line, quantity }) => [line.id, quantity!]),
  );
  const subtotal =
    problems.size === 0
      ? entered
          .filter(({ gone }) => !gone)
          .reduce((sum, { line, quantity }) => sum + line.unitPrice * (quantity ?? 0), 0)
      : null;
  // The preview runs the same rule as the server (applyEdit in orders rules.ts).
  const preview =
    problems.size === 0 && discount !== null
      ? applyEdit(
          lines.map((line) => (line.id in changed ? line : { ...line, ...anyQuantity })),
          { quantities: changed, removed: [...removed], discount },
          deliveryFee,
        )
      : null;
  const discountError =
    discount === null
      ? "Enter an amount, such as 500."
      : preview && !preview.ok && preview.problem === "discount"
        ? "The discount cannot be more than the subtotal."
        : undefined;

  const fail = (message: string) => {
    setError(message);
    requestAnimationFrame(() => alertRef.current?.focus());
  };

  const save = () => {
    if (saving) return;
    if (removed.size === lines.length) {
      return fail("An order needs at least one product. Decline it instead.");
    }
    const firstProblem = lines.find((line) => problems.has(line.id));
    if (firstProblem) return fail(`Check the quantity of ${firstProblem.productName}.`);
    if (discountError) return fail(discountError);
    if (!preview?.ok) return fail("Check the changes and try again.");
    startSaving(async () => {
      const edit = {
        quantities: changed,
        removed: [...removed],
        discount: preview.totals.discount,
      };
      const result = await editOrderAction(slug, orderId, edit, seen).catch(() => null);
      if (result && onConflict(result)) return;
      if (!result?.ok) return fail(result?.error ?? "The changes could not be saved. Try again.");
      toast({ tone: "success", title: `Order ${orderNumber} updated` });
      onSaved();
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
        {entered.map(({ line, gone, quantity }) => {
          const quantityId = `${ids}-${line.id}`;
          const problem = problems.get(line.id);
          return (
            <li key={line.id} className="flex flex-col gap-3 py-3">
              <div className="flex items-start justify-between gap-4">
                <div className="flex min-w-0 flex-col">
                  <span
                    className={cn(
                      "text-body text-text",
                      gone && "text-text-secondary line-through",
                    )}
                  >
                    {line.productName}
                  </span>
                  <span className="text-small text-text-secondary">
                    {[line.variantLabel, line.sku].filter(Boolean).join(" · ")}
                  </span>
                  <span className="text-small text-text-secondary tabular-nums">
                    {formatMoney(line.unitPrice)} {line.unit === null ? "each" : perUnit(line.unit)}
                    {line.packSize > 1 ? ` · sold in ${packWords(line)}` : null}
                  </span>
                </div>
                <span className="shrink-0 text-body font-medium text-text tabular-nums">
                  {gone
                    ? "Removed"
                    : quantity !== null && !problem
                      ? formatMoney(line.unitPrice * quantity)
                      : "–"}
                </span>
              </div>
              <div className="flex flex-wrap items-start gap-2">
                {gone ? null : (
                  <div className="flex flex-col gap-1">
                    <label htmlFor={quantityId} className="sr-only">
                      Quantity of {line.productName}
                      {line.unit === null ? null : `, in ${pluralUnit(line.unit, 2)}`}
                    </label>
                    <div className="w-28">
                      <Input
                        id={quantityId}
                        inputMode="numeric"
                        autoComplete="off"
                        value={quantities[line.id] ?? ""}
                        aria-invalid={problem ? true : undefined}
                        aria-describedby={problem ? `${quantityId}-error` : undefined}
                        onChange={(event) =>
                          setQuantities((current) => ({
                            ...current,
                            [line.id]: event.target.value,
                          }))
                        }
                        className="text-right tabular-nums"
                      />
                    </div>
                    {problem ? (
                      <p id={`${quantityId}-error`} className="text-small text-danger">
                        {problem}
                      </p>
                    ) : null}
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
                  {gone ? "Keep" : "Remove"}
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
        error={discountError}
        className="sm:max-w-xs"
      >
        <Input
          inputMode="decimal"
          autoComplete="off"
          value={discountText}
          onChange={(event) => setDiscountText(event.target.value)}
          className="tabular-nums"
        />
      </Field>

      <dl className="flex flex-col gap-2 text-body">
        <div className="flex justify-between gap-4 text-text-secondary">
          <dt>Subtotal</dt>
          <dd className="tabular-nums">{subtotal === null ? "–" : formatMoney(subtotal)}</dd>
        </div>
        {deliveryFee > 0 ? (
          <div className="flex justify-between gap-4 text-text-secondary">
            <dt>Delivery</dt>
            <dd className="tabular-nums">{formatMoney(deliveryFee)}</dd>
          </div>
        ) : null}
        {preview?.ok && preview.totals.discount > 0 ? (
          <div className="flex justify-between gap-4 text-text-secondary">
            <dt>Discount</dt>
            <dd className="tabular-nums">−{formatMoney(preview.totals.discount)}</dd>
          </div>
        ) : null}
        <div className="-mx-3 flex justify-between gap-4 rounded-md bg-brand-50 px-3 py-2 text-body-lg font-semibold text-text">
          <dt>New total</dt>
          <dd className="tabular-nums">{preview?.ok ? formatMoney(preview.totals.total) : "–"}</dd>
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

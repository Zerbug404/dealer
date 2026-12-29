"use client";

import { Minus, Plus, Trash2 } from "lucide-react";
import { useState, type Ref } from "react";
import {
  fitQuantity,
  largestQuantity,
  smallestQuantity,
  stepQuantity,
  type QuantityRule,
} from "@/modules/orders/rules";
import { cn } from "@/lib/cn";
import { Button } from "@/ui/button";

/**
 * Fewer and more buttons around a quantity that can be typed, in steps of the pack size from
 * the minimum order. A typed number becomes the nearest one the product is sold in. At a limit
 * the button stays focusable (aria-disabled) and does nothing; with `onRemove`, the button at
 * the smallest quantity removes the product instead.
 */
export function QuantityStepper({
  id,
  name,
  quantity,
  rule,
  onChange,
  onRemove,
  moreRef,
  describedBy,
  className,
}: {
  id: string;
  /** More text that explains the steps, such as the minimum order. */
  describedBy?: string;
  className?: string;
  /** What is counted, for the button labels: "Fewer Smart watch S8, Colour: Black". */
  name: string;
  quantity: number;
  rule: QuantityRule;
  onChange: (quantity: number) => void;
  onRemove?: () => void;
  moreRef?: Ref<HTMLButtonElement>;
}) {
  // What is being typed, until the field is left or Enter is pressed.
  const [typed, setTyped] = useState<string | null>(null);
  const atSmallest = quantity <= smallestQuantity(rule);
  const atLargest = quantity >= largestQuantity(rule);
  const removes = atSmallest && onRemove !== undefined;
  const described = describedBy ? `${id} ${describedBy}` : id;
  const commit = () => {
    if (typed === null) return;
    setTyped(null);
    if (typed === "") return;
    const wanted = Number(typed);
    if (wanted === 0 && onRemove) {
      onRemove();
      return;
    }
    const next = fitQuantity(wanted, rule);
    if (next !== quantity) onChange(next);
  };
  return (
    <div
      className={cn(
        // The border sits in the margin, so it is as tall as the Add button it replaces.
        "-my-px flex items-center self-start rounded-md border border-border-strong bg-surface",
        className,
      )}
    >
      <Button
        variant="ghost"
        size="icon"
        className="shrink-0 rounded-r-none aria-disabled:opacity-50"
        aria-label={`${removes ? "Remove" : "Fewer"} ${name}`}
        aria-describedby={described}
        aria-disabled={atSmallest && !removes}
        onClick={() => {
          if (removes) onRemove();
          else if (!atSmallest) onChange(stepQuantity(quantity, rule, -1));
        }}
      >
        {removes ? (
          <Trash2 aria-hidden strokeWidth={1.5} />
        ) : (
          <Minus aria-hidden strokeWidth={1.5} />
        )}
      </Button>
      <input
        // Named only by its label: product cards sit inside the filter form.
        aria-label={`Quantity of ${name}`}
        aria-describedby={describedBy}
        inputMode="numeric"
        enterKeyHint="done"
        autoComplete="off"
        value={typed ?? String(quantity)}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setTyped(event.target.value.replace(/\D/g, "").slice(0, 6))}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          } else if (event.key === "Escape") {
            setTyped(null);
          }
        }}
        className="h-touch w-12 min-w-0 grow bg-transparent text-center text-body-lg font-medium text-text tabular-nums focus-visible:-outline-offset-2"
      />
      <output id={id} aria-live="polite" className="sr-only">
        {`Quantity ${quantity.toLocaleString("en-US")}`}
      </output>
      <Button
        ref={moreRef}
        variant="ghost"
        size="icon"
        className="shrink-0 rounded-l-none aria-disabled:opacity-50"
        aria-label={`More ${name}`}
        aria-describedby={described}
        aria-disabled={atLargest}
        onClick={() => {
          if (!atLargest) onChange(stepQuantity(quantity, rule, 1));
        }}
      >
        <Plus aria-hidden strokeWidth={1.5} />
      </Button>
    </div>
  );
}

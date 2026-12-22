"use client";

import { Minus, Plus } from "lucide-react";
import {
  largestQuantity,
  smallestQuantity,
  stepQuantity,
  type QuantityRule,
} from "@/modules/orders/rules";
import { cn } from "@/lib/cn";
import { Button } from "@/ui/button";

/**
 * Fewer and more buttons around a quantity, in steps of the pack size from the
 * minimum order. At a limit the button stays focusable (aria-disabled) and does nothing.
 */
export function QuantityStepper({
  id,
  name,
  quantity,
  rule,
  onChange,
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
}) {
  const atSmallest = quantity <= smallestQuantity(rule);
  const atLargest = quantity >= largestQuantity(rule);
  return (
    <div
      className={cn(
        "flex items-center self-start rounded-md border border-border-strong",
        className,
      )}
    >
      <Button
        variant="ghost"
        size="lg"
        className="rounded-r-none px-3 aria-disabled:opacity-50"
        aria-label={`Fewer ${name}`}
        aria-describedby={describedBy ? `${id} ${describedBy}` : id}
        aria-disabled={atSmallest}
        onClick={() => {
          if (!atSmallest) onChange(stepQuantity(quantity, rule, -1));
        }}
      >
        <Minus aria-hidden strokeWidth={1.5} />
      </Button>
      <output
        id={id}
        aria-live="polite"
        className="min-w-12 px-2 text-center text-body-lg font-medium text-text tabular-nums"
      >
        <span className="sr-only">Quantity </span>
        {quantity.toLocaleString("en-US")}
      </output>
      <Button
        variant="ghost"
        size="lg"
        className="rounded-l-none px-3 aria-disabled:opacity-50"
        aria-label={`More ${name}`}
        aria-describedby={describedBy ? `${id} ${describedBy}` : id}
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

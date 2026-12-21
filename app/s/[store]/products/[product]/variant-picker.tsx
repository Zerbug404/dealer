"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import {
  chooseOption,
  findVariant,
  isOptionAvailable,
  optionValues,
  stockStatusLabels,
  type StockStatus,
} from "@/modules/storefront/rules";
import type { StorefrontVariant } from "@/modules/storefront/queries";
import { Badge, type BadgeTone } from "@/ui/badge";

const stockTones: Record<StockStatus, BadgeTone> = {
  in_stock: "brand",
  low_stock: "warning",
  out_of_stock: "danger",
};

type Props = { optionNames: string[]; variants: StorefrontVariant[] };

function firstChoice(variants: StorefrontVariant[]): Record<string, string> {
  const available = variants.find((variant) => variant.stock !== "out_of_stock");
  return { ...(available ?? variants[0])!.options };
}

/** Retail price, stock and SKU of the chosen variant, with the options as buttons. */
export function VariantPicker({ optionNames, variants }: Props) {
  const [selection, setSelection] = useState(() => firstChoice(variants));
  const variant = findVariant(optionNames, variants, selection) ?? variants[0]!;
  const status = variant.stock;
  const values = optionValues(optionNames, variants);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3" aria-live="polite">
        <p className="text-value font-semibold text-text tabular-nums">
          {formatMoney(variant.retailPrice)}
        </p>
        {status ? (
          <Badge tone={stockTones[status]} dot>
            {stockStatusLabels[status]}
          </Badge>
        ) : null}
      </div>
      {optionNames.map((option, index) => (
        <fieldset key={option} className="flex flex-col gap-2">
          <legend className="mb-2 text-body text-text-secondary">
            {option}: <span className="font-medium text-text">{selection[option]}</span>
          </legend>
          <div className="flex flex-wrap gap-2">
            {values[index]!.map((value) => {
              const chosen = selection[option] === value;
              const available = isOptionAvailable(optionNames, variants, selection, option, value);
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={chosen}
                  disabled={!available}
                  onClick={() =>
                    setSelection(chooseOption(optionNames, variants, selection, option, value))
                  }
                  className={cn(
                    "min-h-touch min-w-touch rounded-md border px-4 text-body-lg font-medium sm:text-body",
                    chosen
                      ? "border-accent bg-accent-tint text-accent-strong"
                      : "border-border-strong bg-surface text-text hover:border-accent",
                    "disabled:border-dashed disabled:border-border disabled:text-text-secondary disabled:line-through disabled:hover:border-border",
                  )}
                >
                  {value}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
      <p className="text-small text-text-secondary">
        SKU <span className="font-mono text-text">{variant.sku}</span>
      </p>
    </div>
  );
}

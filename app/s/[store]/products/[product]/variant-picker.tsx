"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import {
  chooseOption,
  findVariant,
  isOptionAvailable,
  isValueSoldOut,
  optionValues,
  stockStatusLabels,
  type StockStatus,
} from "@/modules/storefront/rules";
import type { StorefrontVariant, TradeVariantPrice } from "@/modules/storefront/queries";
import {
  orderSizeLines,
  perUnit,
  quantityTotal,
  type SellingRule,
} from "@/modules/storefront/price-lines";
import { variantLabel } from "@/modules/catalog/rules";
import { unitName } from "@/modules/catalog/units";
import { Badge, type BadgeTone } from "@/ui/badge";
import { useBuyBar, ViewCartButton } from "../../buy-bar";
import { CartQuantity, useQuantityInCart } from "../../cart-quantity";
import { OrderSizes } from "../../order-sizes";

const stockTones: Record<StockStatus, BadgeTone> = {
  in_stock: "brand",
  low_stock: "warning",
  out_of_stock: "danger",
};

type Props = {
  productId: string;
  productName: string;
  /** The unit the prices are for, with the minimum order and pack size. */
  rule: SellingRule;
  optionNames: string[];
  variants: StorefrontVariant[];
  /** An approved buyer's prices by variant id, with their list label; null for Retail. */
  trade: { label: string; prices: Record<string, TradeVariantPrice> } | null;
  /** The row about business pricing, under the price. */
  pricing?: ReactNode;
};

function firstChoice(variants: StorefrontVariant[]): Record<string, string> {
  const available = variants.find((variant) => variant.stock !== "out_of_stock");
  return { ...(available ?? variants[0])!.options };
}

/** Price, stock and SKU of the chosen variant, with the options as buttons. */
export function VariantPicker({
  productId,
  productName,
  rule,
  optionNames,
  variants,
  trade,
  pricing,
}: Props) {
  const [selection, setSelection] = useState(() => firstChoice(variants));
  const variant = findVariant(optionNames, variants, selection) ?? variants[0]!;
  const status = variant.stock;
  const values = optionValues(optionNames, variants);
  const tradePrice = trade?.prices[variant.id] ?? null;
  const price = tradePrice?.price ?? variant.retailPrice;
  const sizes = orderSizeLines(rule, price);
  const sizesId = `order-sizes-${productId}`;
  const label = variantLabel(optionNames, variant.options);
  const name = label ? `${productName}, ${label}` : productName;
  const soldOut = status === "out_of_stock";
  const inCart = useQuantityInCart(variant.id);
  useBuyBar(
    // With nothing left to buy, phones keep the store's menu.
    variants.every((item) => item.stock === "out_of_stock")
      ? null
      : {
          productId,
          variantId: variant.id,
          name,
          options: optionNames.map((option) => variant.options[option]).join(", "),
          price,
          unit: unitName(rule.unit),
          minOrderQty: rule.minOrderQty,
          packSize: rule.packSize,
          soldOut,
        },
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3" aria-live="polite">
        <p className="flex flex-wrap items-baseline gap-x-3 tabular-nums">
          {tradePrice ? <span className="sr-only">Your price </span> : null}
          <span>
            <span className="text-value font-semibold text-text">{formatMoney(price)}</span>{" "}
            <span className="text-body-lg text-text-secondary">{perUnit(rule.unit)}</span>
          </span>
          {tradePrice?.strikeRetail ? (
            <s className="text-body-lg text-text-secondary">
              <span className="sr-only">Retail </span>
              {formatMoney(variant.retailPrice)}
            </s>
          ) : null}
        </p>
        {trade && tradePrice ? <Badge tone="neutral">{trade.label}</Badge> : null}
        {status ? (
          <Badge tone={stockTones[status]} dot>
            {stockStatusLabels[status]}
          </Badge>
        ) : null}
        {sizes.length > 0 ? (
          <OrderSizes
            id={sizesId}
            sizes={sizes}
            className="w-full gap-1 text-body-lg text-text sm:text-body"
          />
        ) : null}
      </div>
      {pricing}
      {optionNames.map((option, index) => (
        <fieldset key={option} className="flex flex-col gap-2">
          <legend className="mb-2 text-body text-text-secondary">
            {option}: <span className="font-medium text-text">{selection[option]}</span>
          </legend>
          <div className="flex flex-wrap gap-2">
            {values[index]!.map((value) => {
              const chosen = selection[option] === value;
              const available = isOptionAvailable(optionNames, variants, selection, option, value);
              const none =
                available && isValueSoldOut(optionNames, variants, selection, option, value);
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
                    "min-h-touch min-w-touch rounded-md border px-4 py-1 text-body-lg font-medium sm:text-body",
                    chosen
                      ? "border-accent bg-accent-tint text-accent-strong"
                      : none
                        ? "border-border bg-muted text-text-secondary hover:border-accent"
                        : "border-border-strong bg-surface text-text hover:border-accent",
                    "disabled:border-dashed disabled:border-border disabled:text-text-secondary disabled:line-through disabled:hover:border-border",
                  )}
                >
                  {value}
                  {none ? <span className="block text-caption font-normal">Sold out</span> : null}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
      {soldOut ? null : (
        <div className={cn("flex flex-col gap-3", inCart > 0 ? null : "max-lg:hidden")}>
          {/* Phones and tablets have the same in the bar at the bottom of the screen. */}
          <div className="hidden flex-wrap items-center gap-3 lg:flex">
            <CartQuantity
              key={variant.id}
              id={`quantity-${productId}`}
              productId={productId}
              variantId={variant.id}
              name={name}
              rule={rule}
              size="page"
              describedBy={sizes.length > 0 ? sizesId : undefined}
              className="w-44"
            />
            {inCart > 0 ? <ViewCartButton variant="secondary" className="min-w-44" /> : null}
          </div>
          {/* Under the buttons, so nothing moves away from the pointer after adding. */}
          {inCart > 0 ? (
            <p className="text-body-lg font-medium text-text tabular-nums sm:text-body">
              {quantityTotal(rule, inCart, price)}
            </p>
          ) : null}
        </div>
      )}
      <p className="text-small text-text-secondary">
        SKU <span className="font-mono text-text">{variant.sku}</span>
      </p>
    </div>
  );
}

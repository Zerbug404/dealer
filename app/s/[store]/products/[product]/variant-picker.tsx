"use client";

import { ShoppingCart } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { storePath } from "@/lib/store-path";
import {
  chooseOption,
  findVariant,
  isOptionAvailable,
  optionValues,
  stockStatusLabels,
  type StockStatus,
} from "@/modules/storefront/rules";
import type { StorefrontVariant, TradeVariantPrice } from "@/modules/storefront/queries";
import { smallestQuantity } from "@/modules/orders/rules";
import {
  orderSizeLines,
  perUnit,
  quantityTotal,
  type SellingRule,
} from "@/modules/storefront/price-lines";
import { variantLabel } from "@/modules/catalog/rules";
import { Badge, type BadgeTone } from "@/ui/badge";
import { Button } from "@/ui/button";
import { QuantityStepper } from "../../quantity-stepper";
import { addProblemText } from "@/modules/storefront/cart-store";
import { OrderSizes } from "../../order-sizes";
import { useStoreCart } from "../../store-cart";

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
}: Props) {
  const [selection, setSelection] = useState(() => firstChoice(variants));
  const variant = findVariant(optionNames, variants, selection) ?? variants[0]!;
  const status = variant.stock;
  const values = optionValues(optionNames, variants);
  const tradePrice = trade?.prices[variant.id] ?? null;
  const price = tradePrice?.price ?? variant.retailPrice;
  const sizes = orderSizeLines(rule, price);
  const sizesId = `order-sizes-${productId}`;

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
      {status !== "out_of_stock" ? (
        <AddToCart
          key={variant.id}
          price={price}
          describedBy={sizes.length > 0 ? sizesId : undefined}
          productId={productId}
          variantId={variant.id}
          name={
            variantLabel(optionNames, variant.options)
              ? `${productName}, ${variantLabel(optionNames, variant.options)}`
              : productName
          }
          rule={rule}
        />
      ) : null}
      <p className="text-small text-text-secondary">
        SKU <span className="font-mono text-text">{variant.sku}</span>
      </p>
    </div>
  );
}

/** Quantity in steps of the pack size, and the page's one primary action. */
function AddToCart({
  productId,
  variantId,
  name,
  rule,
  price,
  describedBy,
}: {
  productId: string;
  variantId: string;
  name: string;
  rule: SellingRule;
  /** What this buyer pays for one unit, in cents. */
  price: number;
  /** The pack and minimum lines, which explain the quantity's steps. */
  describedBy?: string;
}) {
  const { add, slug } = useStoreCart();
  const [quantity, setQuantity] = useState(() => smallestQuantity(rule));
  // How many times this variant was added here, so a repeat is announced again.
  const [adds, setAdds] = useState({ count: 0, text: "" });
  // Counts the failed tries, so the same problem is announced again.
  const [problem, setProblem] = useState({ count: 0, text: "" });
  // Next keeps a page the buyer left; clear the line, since the cart may change meanwhile.
  useEffect(() => () => setProblem({ count: 0, text: "" }), []);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <p aria-hidden className="text-small text-text-secondary">
          Quantity
        </p>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <QuantityStepper
            id={`quantity-${productId}`}
            describedBy={describedBy}
            name={name}
            quantity={quantity}
            rule={rule}
            onChange={setQuantity}
            className="w-full justify-between sm:w-auto"
          />
          <Button
            size="lg"
            onClick={() => {
              const result = add(productId, variantId, quantity);
              if (result !== "added") {
                setProblem((previous) => ({
                  count: previous.count + 1,
                  text: addProblemText[result],
                }));
                setAdds({ count: 0, text: "" });
                return;
              }
              setProblem({ count: 0, text: "" });
              setAdds((previous) => {
                const count = previous.count + 1;
                const times = count > 1 ? ` (${count} times)` : "";
                return {
                  count,
                  text: `${quantity.toLocaleString("en-US")} × ${name} added to your cart${times}.`,
                };
              });
            }}
          >
            <ShoppingCart aria-hidden strokeWidth={1.5} />
            Add to cart
          </Button>
        </div>
      </div>
      <p
        aria-live="polite"
        className="text-body-lg font-medium text-text tabular-nums sm:text-body"
      >
        {quantityTotal(rule, quantity, price)}
      </p>
      <div className="flex flex-wrap items-center gap-x-2 text-body text-text">
        <div>
          <p role="status">{adds.text}</p>
          <p role="alert" className="text-danger">
            {problem.text ? <span key={problem.count}>{problem.text}</span> : null}
          </p>
        </div>
        {adds.count > 0 || problem.text ? (
          <Link
            href={storePath(slug, "/cart")}
            className="inline-flex min-h-touch items-center font-medium text-accent underline-offset-4 hover:underline"
          >
            View cart
          </Link>
        ) : null}
      </div>
    </div>
  );
}

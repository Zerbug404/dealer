"use client";

import { Package, ShoppingCart, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatMoney } from "@/lib/money";
import { storePath } from "@/lib/store-path";
import { freeDeliveryShortfall } from "@/modules/orders/rules";
import type { BuyingChoice } from "@/modules/pricing/buying-as";
import type { CartView as Cart, CartViewLine } from "@/modules/storefront/cart";
import { loadCartAction } from "@/modules/storefront/cart-actions";
import {
  cartSubtotal,
  pricesDiffer,
  quantityChanges,
  setLine,
  type QuantityChange,
} from "@/modules/storefront/cart-store";
import { orderSizes, quantityLabel } from "@/modules/storefront/price-lines";
import { stockStatusLabels, type PricingOffer } from "@/modules/storefront/rules";
import { useCart } from "@/modules/storefront/use-cart";
import { Badge } from "@/ui/badge";
import { ProductPhoto } from "@/ui/product-photo";
import { Button, buttonClasses } from "@/ui/button";
import { Card, CardBody } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { ActionBar } from "../action-bar";
import { BuyerChoice, useBuyerChoice, type PriceNote } from "../buyer-choice";
import { CartNotes } from "../cart-notes";
import { useCheckoutDraft } from "../checkout-draft";
import { PricingRow } from "../pricing-row";
import { QuantityStepper } from "../quantity-stepper";
import { Skeleton } from "@/ui/skeleton";

type Load = { status: "loading" } | { status: "error" } | { status: "ready"; cart: Cart };

export function CartSkeleton() {
  return (
    <div role="status" aria-label="Loading cart" className="grid gap-6 lg:grid-cols-3">
      <div className="flex flex-col gap-3 lg:col-span-2">
        {[0, 1, 2].map((row) => (
          <Skeleton key={row} className="h-28 w-full rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-48 w-full rounded-lg" />
    </div>
  );
}

/** The cart page: lines priced by the server for whoever is looking, and a summary. */
export function CartView({
  slug,
  storeId,
  storeName,
  buying,
  offer,
}: {
  slug: string;
  storeId: string;
  storeName: string;
  /** Who the order would be for; null for guests and members of the store. */
  buying: BuyingChoice | null;
  /** What the store says about business pricing to this person. */
  offer: PricingOffer | null;
}) {
  const router = useRouter();
  const choice = useBuyerChoice(slug, buying);
  const buyerId = buying?.current?.id ?? null;
  // The last prices shown, to tell the buyer when another business has different ones.
  const priced = useRef<Cart | null>(null);
  const [priceNote, setPriceNote] = useState<PriceNote | null>(null);
  const { lines, ready, update } = useCart(storeId);
  const checkoutOpen = useCheckoutDraft().draft !== null;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [removed, setRemoved] = useState(0);
  const [changes, setChanges] = useState<QuantityChange[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const [focusAfterRemove, setFocusAfterRemove] = useState<string | null>(null);
  const removeButtons = useRef(new Map<string, HTMLButtonElement>());
  const browseLink = useRef<HTMLAnchorElement>(null);
  const request = useRef(0);
  const key = JSON.stringify(lines);

  useEffect(() => {
    if (!ready || lines.length === 0) return;
    const id = ++request.current;
    // A short pause so a run of stepper taps asks the server once.
    const timer = window.setTimeout(() => {
      loadCartAction(slug, lines).then(
        (result) => {
          if (id !== request.current) return;
          if (!result.ok) {
            setLoad({ status: "error" });
            return;
          }
          setLoad({ status: "ready", cart: result.cart });
          if (result.cart.pricedFor !== buyerId) {
            // Another tab changed the buyer. These prices stay hidden until the page names them.
            router.refresh();
            return;
          }
          const before = priced.current;
          if (before && before.pricedFor !== result.cart.pricedFor) {
            setPriceNote({
              buyerId,
              changed: pricesDiffer(before.lines, result.cart.lines),
            });
          }
          priced.current = result.cart;
          const { unavailable } = result.cart;
          const adjusted = result.cart.lines.filter((line) => line.adjusted);
          if (unavailable.length > 0 || adjusted.length > 0) {
            // Keep the browser's cart in step with what the store can sell now.
            setRemoved((count) => count + unavailable.length);
            const changed = quantityChanges(lines, adjusted);
            setChanges((earlier) => [
              ...earlier.filter((old) => !changed.some((now) => now.variantId === old.variantId)),
              ...changed,
            ]);
            update((current) => {
              let next = current;
              for (const variantId of unavailable) next = setLine(next, variantId, 0);
              for (const line of adjusted) next = setLine(next, line.variantId, line.quantity);
              return next;
            });
          }
        },
        () => {
          if (id === request.current) setLoad({ status: "error" });
        },
      );
    }, 250);
    return () => window.clearTimeout(timer);
    // `key` stands for the lines; `attempt` retries after an error. `buying` is new whenever the
    // server rendered the page again, so prices that did not fit the page are asked for again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready, slug, attempt, buying]);

  // After a remove, keep keyboard focus in the list: the next line, else the previous
  // one, else the empty cart's link.
  useEffect(() => {
    if (focusAfterRemove === null) return;
    const target =
      focusAfterRemove === "" ? browseLink.current : removeButtons.current.get(focusAfterRemove);
    if (!target) return;
    target.focus();
    setFocusAfterRemove(null);
  }, [focusAfterRemove, key]);

  const removeLine = (line: CartViewLine, order: string[]) => {
    const index = order.indexOf(line.variantId);
    setFocusAfterRemove(order[index + 1] ?? order[index - 1] ?? "");
    setAnnouncement(`${lineName(line)} removed.`);
    update((current) => setLine(current, line.variantId, 0));
  };

  return (
    <>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      <CartNotes
        removed={removed}
        changes={changes.filter((change) =>
          lines.some((line) => line.variantId === change.variantId && line.quantity === change.to),
        )}
      />
      {buying && ready && lines.length > 0 ? (
        <Card>
          <CardBody>
            <BuyerChoice
              id="cart-buyer"
              buying={buying}
              choice={choice}
              updating={choice.busy || (load.status === "ready" && load.cart.pricedFor !== buyerId)}
              priceNote={priceNote}
            />
          </CardBody>
        </Card>
      ) : null}
      {body()}
    </>
  );

  function body() {
    if (!ready) return <CartSkeleton />;
    if (lines.length === 0) {
      return (
        <Card>
          <CardBody>
            <EmptyState
              icon={ShoppingCart}
              title="Your cart is empty"
              description={`Add products from ${storeName} to order them here.`}
              action={
                <Link
                  ref={browseLink}
                  href={storePath(slug, "/products")}
                  className={buttonClasses({ size: "lg" })}
                >
                  Browse products
                </Link>
              }
            />
          </CardBody>
        </Card>
      );
    }
    if (load.status === "error") {
      return (
        <Card>
          <CardBody className="flex flex-col items-start gap-3">
            <p role="alert" className="text-body-lg text-text">
              The cart could not be loaded.
            </p>
            <Button variant="secondary" size="lg" onClick={() => setAttempt((count) => count + 1)}>
              Try again
            </Button>
          </CardBody>
        </Card>
      );
    }
    // Never the prices of a buyer other than the one named above.
    if (load.status === "loading" || choice.busy || load.cart.pricedFor !== buyerId) {
      return <CartSkeleton />;
    }

    const { cart } = load;
    const shown = cart.lines.filter((line) =>
      lines.some((item) => item.variantId === line.variantId),
    );
    const quantities = new Map(lines.map((item) => [item.variantId, item.quantity]));
    // The browser's quantities, which may be a tap ahead of the last server read.
    const view = shown.map((line) => {
      const quantity = quantities.get(line.variantId) ?? line.quantity;
      return { ...line, quantity, lineTotal: line.unitPrice * quantity };
    });
    const subtotal = cartSubtotal(view);
    const order = view.map((line) => line.variantId);
    const { checkout } = cart;
    const rule = { fee: checkout.deliveryFee, freeOver: checkout.freeDeliveryOver };
    const label = checkout.delivery ? "Total before delivery" : "Total";
    const action = (size: "lg" | "snug") => (
      <Link
        href={storePath(slug, "/checkout")}
        className={buttonClasses({ size, className: "w-full" })}
      >
        {checkoutOpen ? "Back to checkout" : "Check out"}
      </Link>
    );
    return (
      <>
        <div className="grid items-start gap-6 lg:grid-cols-3">
          <section aria-labelledby="cart-lines" className="flex flex-col gap-3 lg:col-span-2">
            <h3 id="cart-lines" className="sr-only">
              Products
            </h3>
            {cart.label ? (
              <p className="flex flex-wrap items-center gap-2 text-body text-text-secondary">
                Your prices
                <Badge tone="neutral">{cart.label}</Badge>
              </p>
            ) : null}
            {checkout.delivery && checkout.deliveryFee > 0 && checkout.freeDeliveryOver !== null ? (
              <FreeDelivery
                shortfall={freeDeliveryShortfall(subtotal, rule)}
                from={checkout.freeDeliveryOver}
              />
            ) : null}
            <ul className="flex flex-col gap-3">
              {view.map((line) => (
                <li key={line.variantId}>
                  <CartLineRow
                    slug={slug}
                    line={line}
                    removeRef={(element) => {
                      if (element) removeButtons.current.set(line.variantId, element);
                      else removeButtons.current.delete(line.variantId);
                    }}
                    onRemove={() => removeLine(line, order)}
                    onQuantity={(quantity) =>
                      update((current) => setLine(current, line.variantId, quantity))
                    }
                  />
                </li>
              ))}
            </ul>
            <Link
              href={storePath(slug, "/products")}
              className="inline-flex min-h-touch items-center self-start text-body font-medium text-accent underline-offset-4 hover:underline"
            >
              Add more products
            </Link>
            <PricingRow slug={slug} offer={offer} invitation="Buying for a business?" />
          </section>
          <Summary
            cart={cart}
            label={label}
            subtotal={subtotal}
            storeName={storeName}
            action={<div className="hidden lg:block">{action("lg")}</div>}
          />
        </div>
        <ActionBar label={label} amount={subtotal}>
          {action("snug")}
        </ActionBar>
      </>
    );
  }
}

/** How far the cart is from free delivery, in words and as a bar. */
function FreeDelivery({ shortfall, from }: { shortfall: number | null; from: number }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-body font-medium text-text tabular-nums">
        {shortfall === null
          ? "Delivery is free for this order."
          : `Add ${formatMoney(shortfall)} more for free delivery.`}
      </p>
      <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full bg-accent"
          style={{ width: `${shortfall === null ? 100 : (1 - shortfall / from) * 100}%` }}
        />
      </div>
    </div>
  );
}

/** The line's name with its variant, so two variants of one product read apart. */
function lineName(line: CartViewLine): string {
  return line.variantLabel ? `${line.productName}, ${line.variantLabel}` : line.productName;
}

function CartLineRow({
  slug,
  line,
  onQuantity,
  onRemove,
  removeRef,
}: {
  slug: string;
  line: CartViewLine;
  onQuantity: (quantity: number) => void;
  onRemove: () => void;
  removeRef: (element: HTMLButtonElement | null) => void;
}) {
  const name = lineName(line);
  const sizes = orderSizes(line)
    .map((size) => size.label)
    .join(" · ");
  return (
    <article className="flex flex-wrap gap-3 rounded-lg border border-border bg-surface p-3 sm:gap-x-4 sm:p-4">
      <div className="relative size-16 shrink-0 overflow-hidden rounded-md border border-border bg-surface max-xs:size-12 sm:size-20">
        {line.image ? (
          <ProductPhoto path={line.image} alt="" fill sizes="80px" className="object-contain p-1" />
        ) : (
          <div className="flex size-full items-center justify-center bg-muted text-text-secondary">
            <Package aria-hidden className="size-6" strokeWidth={1.5} />
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h4 className="text-body-lg font-medium wrap-anywhere text-text">
            <Link
              href={storePath(slug, `/products/${line.productId}`)}
              className="underline-offset-4 hover:underline"
            >
              {line.productName}
            </Link>
          </h4>
          {line.variantLabel ? (
            <p className="text-small text-text-secondary">{line.variantLabel}</p>
          ) : null}
          {sizes ? <p className="text-small text-text-secondary">{sizes}</p> : null}
          {line.stock === "low_stock" ? (
            <Badge tone="warning" className="self-start">
              {stockStatusLabels.low_stock}
            </Badge>
          ) : null}
        </div>
        <Button
          ref={removeRef}
          variant="ghost"
          size="icon"
          className="-mt-2 -mr-2 shrink-0"
          aria-label={`Remove ${name}`}
          onClick={onRemove}
        >
          <Trash2 aria-hidden strokeWidth={1.5} />
        </Button>
      </div>
      {/* Under the photo too, so the quantity fits a narrow phone and large text. */}
      <div className="flex basis-full flex-wrap items-center gap-x-4 gap-y-2 sm:pl-24">
        <QuantityStepper
          id={`cart-quantity-${line.variantId}`}
          name={name}
          quantity={line.quantity}
          rule={line}
          onChange={onQuantity}
        />
        <div className="ml-auto flex flex-col text-right tabular-nums">
          <p className="text-body-lg font-semibold text-text">{formatMoney(line.lineTotal)}</p>
          <p className="text-small text-text-secondary">
            {quantityLabel(line, line.quantity)} × {formatMoney(line.unitPrice)}
            {line.strikeRetail ? (
              <>
                {" "}
                <s>
                  <span className="sr-only">Retail </span>
                  {formatMoney(line.retailPrice)}
                </s>
              </>
            ) : null}
          </p>
        </div>
      </div>
    </article>
  );
}

function Summary({
  cart,
  label,
  subtotal,
  storeName,
  action,
}: {
  cart: Cart;
  label: string;
  subtotal: number;
  storeName: string;
  /** The way to checkout: in a bar at the bottom on phones and tablets. */
  action: ReactNode;
}) {
  const { checkout } = cart;
  return (
    <section
      aria-labelledby="cart-summary"
      className="flex flex-col gap-4 rounded-lg border border-border bg-accent-tint p-4 sm:p-5 lg:sticky lg:top-22"
    >
      <h3 id="cart-summary" className="text-title-sm font-semibold text-text">
        Summary
      </h3>
      <dl className="flex flex-col gap-2 text-body">
        <div className="flex flex-wrap justify-between gap-x-4">
          <dt className="text-text-secondary">{label}</dt>
          <dd aria-live="polite" className="font-semibold whitespace-nowrap text-text tabular-nums">
            {formatMoney(subtotal)}
          </dd>
        </div>
      </dl>
      <div className="flex flex-col gap-1 text-body text-text-secondary">
        {checkout.pickup ? <p>Pickup from {storeName} is free.</p> : null}
        {checkout.delivery ? (
          <p>
            {checkout.deliveryFee === 0
              ? "Delivery is free."
              : checkout.freeDeliveryOver === null
                ? `Delivery costs ${formatMoney(checkout.deliveryFee)}.`
                : `Delivery costs ${formatMoney(checkout.deliveryFee)}, free from ${formatMoney(checkout.freeDeliveryOver)}.`}
          </p>
        ) : null}
      </div>
      {action}
    </section>
  );
}

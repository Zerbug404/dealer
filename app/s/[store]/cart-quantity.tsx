"use client";

import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { smallestQuantity, type QuantityRule } from "@/modules/orders/rules";
import { addProblemText, setLine } from "@/modules/storefront/cart-store";
import { Button } from "@/ui/button";
import { QuantityStepper } from "./quantity-stepper";
import { useStoreCart } from "./store-cart";

/** How many of a variant this browser's cart holds; 0 while the cart is not known yet. */
export function useQuantityInCart(variantId: string): number {
  const { lines, ready } = useStoreCart();
  if (!ready) return 0;
  return lines.find((line) => line.variantId === variantId)?.quantity ?? 0;
}

/**
 * The way to buy one variant: a button that says how many it adds, then the quantity in the
 * cart, which changes the cart itself. A second tap can never add the minimum order twice.
 * The part takes its place in the parent's row; a problem goes on a row of its own.
 */
export function CartQuantity({
  id,
  productId,
  variantId,
  name,
  rule,
  size,
  describedBy,
  className,
}: {
  id: string;
  productId: string;
  variantId: string;
  /** The product with its options, for screen readers. */
  name: string;
  rule: QuantityRule;
  /** Cards repeat it quietly; on the product page it is the one primary action. */
  size: "card" | "page";
  /** The pack and minimum lines, which explain the steps. */
  describedBy?: string;
  className?: string;
}) {
  const { add, update } = useStoreCart();
  const quantity = useQuantityInCart(variantId);
  const [announcement, setAnnouncement] = useState("");
  // Counts the failed tries, so the same problem is announced again.
  const [problem, setProblem] = useState({ count: 0, text: "" });
  // The button that was pressed is gone after adding or removing: focus moves to its successor.
  const moveFocus = useRef(false);
  // When the last add happened: the bin appears where Add was, so a double tap must not reach it.
  const addedAt = useRef(0);
  const addButton = useRef<HTMLButtonElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const inCart = quantity > 0;
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    (inCart ? moreButton : addButton).current?.focus({ preventScroll: true });
  }, [inCart]);
  // Next keeps a page the buyer left; clear the words, since the cart may change meanwhile.
  useEffect(
    () => () => {
      setProblem({ count: 0, text: "" });
      setAnnouncement("");
    },
    [],
  );

  const fail = (text: string) => setProblem(({ count }) => ({ count: count + 1, text }));
  const change = (next: number) => {
    if (!update((lines) => setLine(lines, variantId, next))) {
      fail("Not changed. This browser could not save your cart.");
      return;
    }
    setProblem({ count: 0, text: "" });
    if (next > 0) return;
    moveFocus.current = true;
    setAnnouncement(`${name} removed from your cart.`);
  };

  const smallest = smallestQuantity(rule);
  const count = smallest > 1 ? ` ${smallest.toLocaleString("en-US")}` : "";
  return (
    <>
      {inCart ? (
        <QuantityStepper
          id={id}
          name={name}
          quantity={quantity}
          rule={rule}
          onChange={change}
          onRemove={() => {
            if (Date.now() - addedAt.current > 500) change(0);
          }}
          moreRef={moreButton}
          describedBy={describedBy}
          className={cn("justify-between self-auto", className)}
        />
      ) : (
        <Button
          ref={addButton}
          size="snug"
          variant={size === "card" ? "tint" : "primary"}
          className={className}
          aria-label={
            size === "card"
              ? count
                ? `Add${count} × ${name} to cart`
                : `Add ${name} to cart`
              : undefined
          }
          aria-describedby={describedBy}
          onClick={() => {
            const result = add(productId, variantId, smallest);
            if (result !== "added") {
              fail(addProblemText[result]);
              return;
            }
            moveFocus.current = true;
            addedAt.current = Date.now();
            setProblem({ count: 0, text: "" });
            setAnnouncement(`${smallest.toLocaleString("en-US")} × ${name} added to your cart.`);
          }}
        >
          <Plus aria-hidden strokeWidth={1.5} />
          {`Add${count}${size === "card" ? "" : " to cart"}`}
        </Button>
      )}
      <span role="status" className="sr-only">
        {announcement}
      </span>
      <p role="alert" className="w-full text-small text-danger empty:hidden">
        {problem.text ? <span key={problem.count}>{problem.text}</span> : null}
      </p>
    </>
  );
}

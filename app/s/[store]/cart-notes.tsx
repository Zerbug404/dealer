import type { QuantityChange } from "@/modules/storefront/cart-store";

/**
 * What the store changed in the buyer's cart: products it no longer sells, and quantities.
 * Keep it on the page while the cart loads, so screen readers announce what appears in it.
 */
export function CartNotes({
  removed,
  changes,
}: {
  removed: number;
  changes: readonly QuantityChange[];
}) {
  const empty = removed === 0 && changes.length === 0;
  return (
    <div role="status" className={empty ? "sr-only" : "flex flex-col gap-2"}>
      {removed > 0 ? (
        <p className="rounded-md bg-muted px-4 py-3 text-body text-text">
          {removed === 1
            ? "1 product was removed because it is no longer available."
            : `${removed} products were removed because they are no longer available.`}
        </p>
      ) : null}
      {changes.map((change) => (
        <p
          key={change.variantId}
          className="rounded-md bg-muted px-4 py-3 text-body text-text tabular-nums"
        >
          {`${change.name}: quantity changed from ${change.from.toLocaleString("en-US")} to ${change.to.toLocaleString("en-US")} to fit the store’s minimum order or pack size.`}
        </p>
      ))}
    </div>
  );
}

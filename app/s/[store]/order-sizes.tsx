import { cn } from "@/lib/cn";
import type { OrderSizeLine } from "@/modules/storefront/price-lines";

/** The lines under a price: "Pack of 12: Rs 4,680", "Min 24 pieces: Rs 9,360". */
export function OrderSizes({
  id,
  sizes,
  className,
}: {
  id?: string;
  sizes: OrderSizeLine[];
  className: string;
}) {
  return (
    <ul id={id} className={cn("flex flex-col tabular-nums", className)}>
      {sizes.map(({ label, amount }) => (
        <li key={label}>
          {label}: <span className="wrap-break-word">{amount.replaceAll(" ", "\u00a0")}</span>
        </li>
      ))}
    </ul>
  );
}

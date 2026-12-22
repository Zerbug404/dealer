import Link from "next/link";
import { cn } from "@/lib/cn";
import { storePath } from "@/lib/store-path";

/**
 * The quiet "Trade prices available" link (docs/specs/M3-pricing.md). Shown only
 * when the store has a price list besides Retail. It is in the store tabs too,
 * but those scroll on phones, so lists and the product page repeat it once.
 */
export function TradePricesLink({ slug, className }: { slug: string; className?: string }) {
  return (
    <Link
      href={storePath(slug, "/trade")}
      className={cn(
        "inline-flex min-h-touch items-center self-start text-body-lg font-medium text-accent underline-offset-4 hover:underline sm:text-body",
        className,
      )}
    >
      Trade prices available
    </Link>
  );
}

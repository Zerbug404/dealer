import Link from "next/link";
import { playDemoBuyerAction } from "@/modules/demo/actions";
import { demoBuyer } from "@/modules/demo/queries";
import type { DemoBuyer } from "@/modules/demo/rules";
import type { StoreSummary } from "@/modules/storefront/queries";
import { cn } from "@/lib/cn";

const buyers: { as: DemoBuyer; label: string }[] = [
  { as: "retail", label: "Retail customer" },
  { as: "trade", label: "Trade buyer" },
];

/** Above every demo store: says it is made up and, in a person's own copy, whom they play. */
export async function DemoStrip({ store }: { store: StoreSummary }) {
  if (store.demo === "master") {
    return (
      <div className="border-b border-border bg-info-bg">
        <p className="mx-auto w-full max-w-content px-4 py-3 text-body text-text lg:px-6">
          Demo store. The business, its products and prices are made up, and it takes no orders.
        </p>
      </div>
    );
  }
  const playing = await demoBuyer();
  return (
    <div className="border-b border-border bg-info-bg">
      <div className="mx-auto flex w-full max-w-content flex-wrap items-center gap-x-2 px-4 text-small text-text sm:gap-x-4 sm:text-body lg:px-6">
        <p className="font-medium">
          Demo<span className="max-sm:sr-only"> store</span>
        </p>
        <form action={playDemoBuyerAction} className="flex items-center">
          <input type="hidden" name="store" value={store.slug} />
          <span className="mr-1 max-sm:sr-only">Buying as</span>
          {buyers.map(({ as, label }) => (
            <button
              key={as}
              type="submit"
              name="as"
              value={as}
              aria-pressed={playing === as}
              className={cn(
                "inline-flex min-h-touch items-center rounded-md px-2 underline-offset-4",
                playing === as ? "font-semibold" : "text-text-secondary underline hover:text-text",
              )}
            >
              {label}
            </button>
          ))}
        </form>
        <Link
          href={`/w/${store.slug}`}
          className="ml-auto inline-flex min-h-touch items-center font-medium underline underline-offset-4"
        >
          Dashboard
        </Link>
      </div>
    </div>
  );
}

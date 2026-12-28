import type { ReactNode } from "react";
import { formatMoney } from "@/lib/money";
import { Skeleton } from "@/ui/skeleton";

/**
 * The cart's and checkout's one action, within thumb reach on phones and tablets, in place of
 * the store's menu. Put it last in the page. Computers have the same action in the summary.
 * With large text the amount and the button take two rows.
 */
export function ActionBar({
  label,
  amount,
  children,
}: {
  label: string;
  /** In cents; null while the prices are not known. */
  amount: number | null;
  children: ReactNode;
}) {
  return (
    <div
      data-bottom-bar
      data-action-bar
      className="sticky bottom-0 z-20 -mx-4 border-t border-border bg-surface pb-safe-bottom lg:hidden print:hidden"
    >
      <div className="mx-auto flex min-h-bottom-bar max-w-2xl flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-1.5">
        {/* The summary above says the same to screen readers. */}
        <div aria-hidden className="grow whitespace-nowrap tabular-nums">
          <p className="text-caption text-text-secondary">{label}</p>
          {amount === null ? (
            <Skeleton className="h-5 w-20" />
          ) : (
            <p className="text-body-lg leading-5 font-semibold text-text">{formatMoney(amount)}</p>
          )}
        </div>
        <div className="grow basis-40">{children}</div>
      </div>
    </div>
  );
}

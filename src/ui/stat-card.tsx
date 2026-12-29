import { ArrowDownRight, ArrowUpRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type StatTone = "brand" | "warning" | "danger";

const iconTones: Record<StatTone, string> = {
  brand: "bg-brand-50 text-brand-600",
  warning: "bg-warning-bg text-warning",
  danger: "bg-danger-bg text-danger",
};

type StatCardProps = {
  icon: LucideIcon;
  label: string;
  value: string;
  tone?: StatTone;
  /** Whole-number percentage change; leave out to hide it. */
  change?: { percent: number; against: ReactNode } | null;
  /** In four columns, gives the value the full width under the icon: room for long amounts. */
  stacked?: boolean;
  className?: string;
};

function Change({ percent, against }: { percent: number; against: ReactNode }) {
  const Icon = percent < 0 ? ArrowDownRight : ArrowUpRight;
  return (
    <span className="flex flex-wrap items-center gap-x-1 text-small text-text-secondary">
      <span
        className={cn(
          "inline-flex items-center gap-0.5 font-medium tabular-nums",
          percent < 0 ? "text-danger" : percent > 0 ? "text-brand-600" : "text-text-secondary",
        )}
      >
        {percent !== 0 ? <Icon aria-hidden className="size-4" strokeWidth={1.5} /> : null}
        <span className="sr-only">
          {percent < 0 ? "Down " : percent > 0 ? "Up " : "No change, "}
        </span>
        {percent === 0 ? "0%" : `${Math.abs(percent)}%`}
      </span>
      <span>{against}</span>
    </span>
  );
}

/** A count with a label and an icon, for rows of totals; optionally its change. */
export function StatCard({
  icon: Icon,
  label,
  value,
  tone = "brand",
  change,
  stacked = false,
  className,
}: StatCardProps) {
  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-lg border border-border bg-surface p-4 sm:gap-4 sm:p-5",
        stacked && "xl:relative",
        className,
      )}
    >
      <div
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-lg sm:size-12",
          stacked && "xl:absolute",
          iconTones[tone],
        )}
      >
        <Icon aria-hidden className="size-5 sm:size-6" strokeWidth={1.5} />
      </div>
      <div className="flex min-w-0 flex-col">
        <span
          className={cn(
            "truncate text-body text-text-secondary",
            stacked && "xl:mb-2 xl:ml-16 xl:leading-12",
          )}
        >
          {label}
        </span>
        {/* Ten million rupees with cents is wider than a card at 1,280 px. */}
        <span
          className={cn(
            "font-semibold whitespace-nowrap text-text tabular-nums",
            value.length > 15 ? "text-title-sm" : "text-value",
          )}
        >
          {value}
        </span>
        {change ? <Change percent={change.percent} against={change.against} /> : null}
      </div>
    </div>
  );
}

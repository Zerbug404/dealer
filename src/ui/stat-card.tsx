import type { LucideIcon } from "lucide-react";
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
  className?: string;
};

/** A count with a label and an icon, for the row of totals above a list. */
export function StatCard({ icon: Icon, label, value, tone = "brand", className }: StatCardProps) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-lg border border-border bg-surface p-4 sm:gap-4 sm:p-5",
        className,
      )}
    >
      <div
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-lg sm:size-12",
          iconTones[tone],
        )}
      >
        <Icon aria-hidden className="size-5 sm:size-6" strokeWidth={1.5} />
      </div>
      <div className="flex min-w-0 flex-col">
        <span className="text-value font-semibold text-text tabular-nums">{value}</span>
        <span className="truncate text-body text-text-secondary">{label}</span>
      </div>
    </div>
  );
}

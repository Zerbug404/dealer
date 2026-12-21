import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type BadgeTone = "neutral" | "brand" | "warning" | "danger" | "info" | "outline" | "accent";

const tones: Record<BadgeTone, string> = {
  neutral: "bg-muted text-text",
  brand: "bg-brand-50 text-brand-700",
  warning: "bg-warning-bg text-warning",
  danger: "bg-danger-bg text-danger",
  info: "bg-info-bg text-info",
  outline: "border border-border-strong text-text-secondary",
  // Takes its hue from the nearest data-accent (store accents, price list hues).
  accent: "bg-accent-tint text-accent-strong",
};

type BadgeProps = { tone?: BadgeTone; dot?: boolean; className?: string; children: ReactNode };

/** Short status or label. Colour is never the only signal: the text always says the state. */
export function Badge({ tone = "neutral", dot, className, children }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-sm px-2 text-caption font-medium whitespace-nowrap",
        tones[tone],
        className,
      )}
    >
      {dot ? <span aria-hidden className="size-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}

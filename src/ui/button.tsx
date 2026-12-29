import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

export type ButtonVariant =
  "primary" | "secondary" | "tint" | "ghost" | "ghost-brand" | "ghost-danger" | "danger";
/** `icon` is one square icon; `snug` is `lg` for tight rows, such as product cards. */
export type ButtonSize = "md" | "lg" | "snug" | "icon";

const base =
  "inline-flex items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 [&_svg]:size-5 [&_svg]:shrink-0";

const variants: Record<ButtonVariant, string> = {
  // accent is brand-600 everywhere except store pages, which may pick another accent.
  primary: "bg-accent text-text-on-brand hover:bg-accent-strong active:bg-accent-strong",
  secondary: "border border-border-strong bg-surface text-text hover:bg-bg active:bg-muted",
  // The same action on every item of a list, such as Add on product cards.
  tint: "bg-accent-tint text-accent-strong hover:bg-muted active:bg-muted",
  ghost: "text-text hover:bg-muted active:bg-muted",
  // For a text button that must read as one, such as in a table.
  "ghost-brand": "text-brand-600 hover:bg-brand-50 active:bg-brand-50",
  "ghost-danger": "text-danger hover:bg-danger-bg active:bg-danger-bg",
  danger: "bg-danger text-text-on-brand hover:brightness-90 active:brightness-90",
};

const sizes: Record<ButtonSize, string> = {
  md: "h-touch px-4 text-body-lg sm:h-10 sm:text-body",
  lg: "h-touch px-5 text-body-lg",
  snug: "h-touch px-3 text-body-lg",
  icon: "size-touch",
};

/** Class names for a button, for use on links styled as buttons. */
export function buttonClasses({
  variant = "primary",
  size = "md",
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}): string {
  return cn(base, variants[variant], sizes[size], className);
}

export type ButtonProps = ComponentProps<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
};

/** One primary button per view; everything else is secondary or ghost. */
export function Button({ variant, size, className, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={buttonClasses({ variant, size, className })} {...props} />;
}

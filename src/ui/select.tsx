import { ChevronDown } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";
import { controlClasses } from "./field";

/**
 * Native select, styled. Native keeps phone pickers and keyboard behaviour.
 * `size="lg"` keeps the 44 px touch height at every width (store pages).
 */
export function Select({
  className,
  children,
  size = "md",
  ...props
}: Omit<ComponentProps<"select">, "size"> & { size?: "md" | "lg" }) {
  return (
    <div className={cn("relative", className)}>
      <select
        className={cn(controlClasses, "h-touch appearance-none pr-10", size === "md" && "sm:h-10")}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3 size-5 -translate-y-1/2 text-text-secondary"
        strokeWidth={1.5}
      />
    </div>
  );
}

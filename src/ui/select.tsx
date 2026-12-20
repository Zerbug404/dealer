import { ChevronDown } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";
import { controlClasses } from "./field";

/** Native select, styled. Native keeps phone pickers and keyboard behaviour. */
export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <div className={cn("relative", className)}>
      <select className={cn(controlClasses, "h-touch appearance-none pr-10 sm:h-10")} {...props}>
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className="text-text-secondary pointer-events-none absolute top-1/2 right-3 size-5 -translate-y-1/2"
        strokeWidth={1.5}
      />
    </div>
  );
}

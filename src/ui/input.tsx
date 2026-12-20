import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";
import { controlClasses } from "./field";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(controlClasses, "h-touch sm:h-10", className)} {...props} />;
}

type PrefixInputProps = ComponentProps<"input"> & { prefix: string };

/** Input with fixed text in front, such as a domain before a store link. */
export function PrefixInput({ prefix, className, ...props }: PrefixInputProps) {
  return (
    <div
      className={cn(
        controlClasses,
        "flex h-touch items-center focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-600 focus-within:outline-solid sm:h-10",
        props["aria-invalid"] ? "border-danger" : null,
        className,
      )}
    >
      <span aria-hidden className="whitespace-nowrap text-text-secondary select-none">
        {prefix}/
      </span>
      <input
        className="h-full min-w-0 flex-1 bg-transparent outline-none focus-visible:outline-none"
        {...props}
      />
    </div>
  );
}

export function Textarea({ className, rows = 4, ...props }: ComponentProps<"textarea">) {
  return <textarea rows={rows} className={cn(controlClasses, "py-3", className)} {...props} />;
}

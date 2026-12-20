import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";
import { controlClasses } from "./field";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(controlClasses, "h-touch sm:h-10", className)} {...props} />;
}

export function Textarea({ className, rows = 4, ...props }: ComponentProps<"textarea">) {
  return <textarea rows={rows} className={cn(controlClasses, "py-3", className)} {...props} />;
}

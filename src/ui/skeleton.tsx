import { cn } from "@/lib/cn";

/** Loading placeholder. Size it with width and height classes that match the content it replaces. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("bg-muted animate-pulse rounded-sm", className)} />;
}

import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

type EmptyStateProps = {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
};

/** Shown when a list or screen has no data yet. Says what to do next, with one action. */
export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn("flex flex-col items-center gap-4 px-6 py-12 text-center", className)}>
      <div className="flex size-12 items-center justify-center rounded-lg bg-accent-tint text-accent">
        <Icon aria-hidden className="size-6" strokeWidth={1.5} />
      </div>
      <div className="flex max-w-sm flex-col gap-1">
        <h3 className="text-title-sm font-semibold text-text">{title}</h3>
        <p className="text-body text-text-secondary">{description}</p>
      </div>
      {action}
    </div>
  );
}

import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

/** White panel with a 1 px border and no shadow. */
export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("rounded-lg border border-border bg-surface", className)} {...props} />;
}

type CardHeaderProps = { title: string; description?: ReactNode; action?: ReactNode };

export function CardHeader({ title, description, action }: CardHeaderProps) {
  return (
    <div className="flex items-start justify-between gap-4 p-5 pb-0 sm:p-6 sm:pb-0">
      <div className="flex flex-col gap-1">
        <h2 className="text-title-sm font-semibold text-text">{title}</h2>
        {description ? <p className="text-body text-text-secondary">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function CardBody({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("p-5 sm:p-6", className)} {...props} />;
}

"use client";

import { SlidersHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { buttonClasses } from "@/ui/button";
import { Select } from "@/ui/select";

/** The filter panel: always shown on desktop, opened with a button on phones. */
export function FilterPanel({
  activeCount,
  children,
}: {
  activeCount: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className={buttonClasses({ variant: "secondary", className: "w-full lg:hidden" })}
      >
        <SlidersHorizontal aria-hidden strokeWidth={1.5} />
        {activeCount > 0 ? `Filters (${activeCount})` : "Filters"}
      </button>
      <div id={id} className={cn(open ? "block" : "hidden", "lg:block")}>
        {children}
      </div>
    </div>
  );
}

/** A select that applies its form as soon as it changes. */
export function SubmitOnChangeSelect(props: React.ComponentProps<typeof Select>) {
  return <Select {...props} onChange={(event) => event.currentTarget.form?.requestSubmit()} />;
}

/**
 * The search and filter form. A plain GET form without JavaScript; with it, empty
 * fields are left out of the address and the page changes without a full load.
 */
export function ProductsForm({
  action,
  defaults,
  className,
  children,
}: {
  action: string;
  /** Values left out of the address because they are the default. */
  defaults: Record<string, string>;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  return (
    <form
      action={action}
      method="get"
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        const params = new URLSearchParams();
        for (const [name, value] of new FormData(event.currentTarget)) {
          if (typeof value !== "string" || !value.trim() || defaults[name] === value) continue;
          params.set(name, value.trim());
        }
        const search = params.toString();
        router.push(search ? `${action}?${search}` : action);
      }}
    >
      {children}
    </form>
  );
}

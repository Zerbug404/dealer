"use client";

import { SlidersHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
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
 * When the address changes some other way (Clear filters, the browser's Back), the
 * fields follow it, so an old search or filter is never sent again.
 */
export function ProductsForm({
  action,
  applied,
  defaults,
  className,
  children,
}: {
  action: string;
  /** The search and filters the page shows, as an address query without the page number. */
  applied: string;
  /** Values left out of the address because they are the default. */
  defaults: Record<string, string>;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const mounted = useRef(false);
  const sent = useRef<string | null>(null);
  useEffect(() => {
    // Leave the fields alone on the first load and after this form's own submit: they
    // already match, and the buyer may have typed since.
    const own = !mounted.current || sent.current === applied;
    mounted.current = true;
    sent.current = null;
    if (own || !form.current) return;
    const values = new URLSearchParams(applied);
    for (const field of form.current.elements) {
      if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement)) continue;
      const value = values.get(field.name) ?? defaults[field.name] ?? "";
      if (field instanceof HTMLInputElement && field.type === "checkbox") {
        field.checked = field.value === value;
      } else {
        field.value = value;
      }
    }
    // `defaults` is a new object on every render; only a new address matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied]);
  return (
    <form
      ref={form}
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
        const query = search ? `?${search}` : "";
        sent.current = query;
        router.push(`${action}${query}`);
      }}
    >
      {children}
    </form>
  );
}

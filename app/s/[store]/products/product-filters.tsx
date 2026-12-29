"use client";

import { SlidersHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";
import { buttonClasses } from "@/ui/button";
import { Select } from "@/ui/select";

const FiltersOpen = createContext<{ open: boolean; toggle: () => void; id: string } | null>(null);

function useFiltersOpen() {
  const state = useContext(FiltersOpen);
  if (!state) throw new Error("Filters must be inside <ProductsForm>");
  return state;
}

/** Opens the filter panel on phones and tablets. */
export function FilterButton({ activeCount }: { activeCount: number }) {
  const { open, toggle, id } = useFiltersOpen();
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={id}
      onClick={toggle}
      className={buttonClasses({ variant: "secondary", className: "min-h-touch grow lg:hidden" })}
    >
      <SlidersHorizontal aria-hidden strokeWidth={1.5} />
      {activeCount > 0 ? `Filters (${activeCount})` : "Filters"}
    </button>
  );
}

/** The filter panel: always shown on computers, opened with the button before that. */
export function FilterPanel({ children }: { children: ReactNode }) {
  const { open, id } = useFiltersOpen();
  return (
    <div id={id} className={cn(open ? "block" : "hidden", "lg:block")}>
      {children}
    </div>
  );
}

/** A select that applies its form as soon as it changes. */
export function SubmitOnChangeSelect(props: React.ComponentProps<typeof Select>) {
  return <Select {...props} onChange={(event) => event.currentTarget.form?.requestSubmit()} />;
}

/**
 * The filter form. The store's search and the open category travel along as hidden fields. A plain GET form without JavaScript; with it, empty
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
  const id = useId();
  const [open, setOpen] = useState(false);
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
      // The quantities on the product cards are not filters.
      if (!field.name) continue;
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
      <FiltersOpen value={{ open, toggle: () => setOpen(!open), id }}>{children}</FiltersOpen>
    </form>
  );
}

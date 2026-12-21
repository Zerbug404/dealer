"use client";

import { ChevronDown, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  createContext,
  use,
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type ReactNode,
} from "react";
import { parseMoney } from "@/lib/money";
import { bulkProductsAction } from "@/modules/catalog/actions";
import type { CategoryOption } from "@/modules/catalog/queries";
import { parsePercent } from "@/modules/catalog/rules";
import { Button } from "@/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/ui/dropdown-menu";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";
import { Select } from "@/ui/select";
import { useToast } from "@/ui/toast";

const count = new Intl.NumberFormat("en-US");
const products = (value: number) =>
  `${count.format(value)} ${value === 1 ? "product" : "products"}`;

type Selection = {
  pageIds: string[];
  total: number;
  selected: Set<string>;
  /** Every product matching the filters, not only this page. */
  all: boolean;
  toggle: (id: string, on: boolean) => void;
  togglePage: (on: boolean) => void;
  selectAll: () => void;
  clear: () => void;
};

const SelectionContext = createContext<Selection | null>(null);

/** Holds which products are selected. Key it by the list address so it resets on a new page. */
export function BulkSelection({
  pageIds,
  total,
  children,
}: {
  pageIds: string[];
  total: number;
  children: ReactNode;
}) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [all, setAll] = useState(false);
  const value: Selection = {
    pageIds,
    total,
    selected,
    all,
    toggle(id, on) {
      setAll(false);
      setSelected((current) => {
        const next = new Set(current);
        if (on) next.add(id);
        else next.delete(id);
        return next;
      });
    },
    togglePage(on) {
      setAll(false);
      setSelected(on ? new Set(pageIds) : new Set());
    },
    selectAll() {
      setSelected(new Set(pageIds));
      setAll(true);
    },
    clear() {
      setAll(false);
      setSelected(new Set());
    },
  };
  return <SelectionContext value={value}>{children}</SelectionContext>;
}

function useSelection() {
  return use(SelectionContext)!;
}

const boxClasses = "size-5 shrink-0 cursor-pointer accent-brand-600";

/** The checkbox at the start of a product row. */
export function SelectProduct({ id, name }: { id: string; name: string }) {
  const selection = useSelection();
  return (
    <label className="flex size-touch shrink-0 cursor-pointer items-center justify-center">
      <input
        type="checkbox"
        className={boxClasses}
        aria-label={`Select ${name}`}
        checked={selection.all || selection.selected.has(id)}
        onChange={(event) => selection.toggle(id, event.target.checked)}
      />
    </label>
  );
}

/** Selects or clears every product on this page. */
export function SelectPage({ label, showLabel = false }: { label: string; showLabel?: boolean }) {
  const selection = useSelection();
  const box = useRef<HTMLInputElement>(null);
  const chosen = selection.pageIds.filter((id) => selection.selected.has(id)).length;
  const every = selection.all || (chosen > 0 && chosen === selection.pageIds.length);
  const some = !every && chosen > 0;
  useEffect(() => {
    if (box.current) box.current.indeterminate = some;
  }, [some]);
  return (
    <label className="flex min-h-touch shrink-0 cursor-pointer items-center gap-3">
      <span className="flex size-touch items-center justify-center">
        <input
          ref={box}
          type="checkbox"
          className={boxClasses}
          aria-label={showLabel ? undefined : label}
          checked={every}
          onChange={(event) => selection.togglePage(event.target.checked)}
        />
      </span>
      {showLabel ? <span className="text-body text-text">{label}</span> : null}
    </label>
  );
}

type Change = "category" | "status" | "featured" | "price" | "percent" | "delete";

const titles: Record<Change, string> = {
  category: "Set category",
  status: "Set status",
  featured: "Set Featured",
  price: "Set Retail price",
  percent: "Change Retail price by percentage",
  delete: "Delete",
};

/** The bar above the list while products are selected, with the bulk changes. */
export function BulkBar({
  slug,
  filters,
  categories,
}: {
  slug: string;
  filters: Record<string, string>;
  categories: CategoryOption[];
}) {
  const selection = useSelection();
  const router = useRouter();
  const toast = useToast();
  const [change, setChange] = useState<Change | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const keepButton = useRef<HTMLButtonElement>(null);
  const size = selection.all ? selection.total : selection.selected.size;
  if (size === 0) return null;
  const everyOnPage = selection.pageIds.every((id) => selection.selected.has(id));

  function open(next: Change) {
    setError(null);
    setFieldError(null);
    setChange(next);
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!change) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const invalid = (name: string, message: string) => {
      setFieldError(message);
      form.querySelector<HTMLElement>(`[name="${name}"]`)?.focus();
    };
    let body: Record<string, unknown>;
    if (change === "category") {
      const value = String(data.get("category") ?? "");
      if (!value) {
        invalid("category", "Choose a category, or No category.");
        return;
      }
      body = { kind: "category", categoryId: value === "none" ? null : value };
    } else if (change === "status") {
      body = { kind: "status", status: String(data.get("status")) };
    } else if (change === "featured") {
      body = { kind: "featured", featured: data.get("featured") === "yes" };
    } else if (change === "price") {
      const cents = parseMoney(String(data.get("price") ?? ""));
      if (cents === null) {
        invalid("price", "Enter a price such as 1250 or 1250.50.");
        return;
      }
      body = { kind: "price", cents };
    } else if (change === "percent") {
      const percent = parsePercent(String(data.get("percent") ?? ""));
      const lower = data.get("direction") === "lower";
      if (percent === null || percent === 0 || (lower && percent >= 100) || percent > 1000) {
        invalid(
          "percent",
          lower
            ? "Enter a percentage above 0 and below 100, such as 10 or 12.5."
            : "Enter a percentage from 0.01 to 1,000, such as 10 or 12.5.",
        );
        return;
      }
      body = { kind: "percent", percent: lower ? -percent : percent };
    } else {
      body = { kind: "delete" };
    }
    const target = selection.all
      ? { kind: "filter", filters }
      : { kind: "ids", ids: [...selection.selected] };
    setError(null);
    setFieldError(null);
    startTransition(async () => {
      const result = await bulkProductsAction(slug, target, body).catch(() => null);
      if (!result || !result.ok) {
        setError(result?.error ?? "The change was not saved. Try again.");
        return;
      }
      setChange(null);
      selection.clear();
      toast({
        tone: "success",
        title: `${change === "delete" ? "Deleted" : "Updated"} ${products(result.products)}`,
      });
      router.refresh();
    });
  }

  const deleting = change === "delete";
  return (
    <div
      role="region"
      aria-label="Selected products"
      className="flex flex-col gap-3 border-t border-border bg-brand-50 px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 sm:justify-start">
        <p
          className="text-body-lg font-medium text-text tabular-nums sm:text-body"
          aria-live="polite"
        >
          {selection.all ? `All ${products(size)} selected` : `${count.format(size)} selected`}
        </p>
        {!selection.all && everyOnPage && selection.total > selection.pageIds.length ? (
          <Button variant="ghost" onClick={selection.selectAll}>
            Select all {products(selection.total)}
          </Button>
        ) : null}
        <Button variant="ghost" onClick={selection.clear}>
          <X aria-hidden strokeWidth={1.5} />
          Clear selection
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:flex">
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary">
              Edit selected
              <ChevronDown aria-hidden strokeWidth={1.5} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onSelect={() => open("category")}>Set category</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => open("status")}>Set status</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => open("featured")}>{titles.featured}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => open("price")}>Set Retail price</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => open("percent")}>{titles.percent}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="secondary" onClick={() => open("delete")}>
          <Trash2 aria-hidden strokeWidth={1.5} />
          Delete
        </Button>
      </div>

      <Dialog
        open={change !== null}
        onOpenChange={(next) => {
          // A running change cannot be cancelled, so the dialog stays until it ends.
          if (!next && !pending) setChange(null);
        }}
      >
        <DialogContent
          title={deleting ? `Delete ${products(size)}?` : change ? titles[change] : ""}
          description={
            deleting
              ? "The products and all their variants are removed. This cannot be undone."
              : `Applies to ${products(size)}${change === "price" || change === "percent" ? ", every variant" : ""}.`
          }
          onOpenAutoFocus={
            deleting
              ? (event) => {
                  // Start on the safe choice.
                  event.preventDefault();
                  keepButton.current?.focus();
                }
              : undefined
          }
          footer={
            <>
              <DialogClose asChild>
                <Button variant="secondary" ref={keepButton} disabled={pending}>
                  {deleting ? "Keep products" : "Cancel"}
                </Button>
              </DialogClose>
              <Button
                type="submit"
                form="bulk-change"
                variant={deleting ? "danger" : "primary"}
                disabled={pending}
              >
                {pending
                  ? deleting
                    ? "Deleting"
                    : "Saving"
                  : deleting
                    ? `Delete ${products(size)}`
                    : `Apply to ${products(size)}`}
              </Button>
            </>
          }
        >
          <form id="bulk-change" onSubmit={apply} noValidate>
            <fieldset disabled={pending} className="flex flex-col gap-4">
              {change === "category" ? (
                <Field id="bulk-category" label="Category" error={fieldError ?? undefined}>
                  <Select name="category" defaultValue="">
                    <option value="" disabled>
                      Choose a category
                    </option>
                    <option value="none">No category</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
              {change === "status" ? (
                <Field
                  id="bulk-status"
                  label="Status"
                  hint="Hidden products stay out of your store."
                >
                  <Select name="status" defaultValue="active">
                    <option value="active">Active</option>
                    <option value="hidden">Hidden</option>
                  </Select>
                </Field>
              ) : null}
              {change === "featured" ? (
                <Field
                  id="bulk-featured"
                  label="Featured"
                  hint="Featured products show in the Featured section of your store home."
                >
                  <Select name="featured" defaultValue="yes">
                    <option value="yes">Featured</option>
                    <option value="no">Not featured</option>
                  </Select>
                </Field>
              ) : null}
              {change === "price" ? (
                <Field id="bulk-price" label="Retail price (Rs)" error={fieldError ?? undefined}>
                  <Input name="price" inputMode="decimal" autoComplete="off" required />
                </Field>
              ) : null}
              {change === "percent" ? (
                <div className="grid grid-cols-2 gap-3">
                  <Field id="bulk-direction" label="Change">
                    <Select name="direction" defaultValue="raise">
                      <option value="raise">Raise by</option>
                      <option value="lower">Lower by</option>
                    </Select>
                  </Field>
                  <Field id="bulk-percent" label="Percentage" error={fieldError ?? undefined}>
                    <Input name="percent" inputMode="decimal" autoComplete="off" required />
                  </Field>
                </div>
              ) : null}
              {change === "percent" ? (
                <p className="text-small text-text-secondary">
                  Each price is rounded to the cent. A priced variant never drops below Rs 0.01.
                </p>
              ) : null}
              {error ? (
                <p role="alert" className="text-body text-danger">
                  {error}
                </p>
              ) : null}
            </fieldset>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

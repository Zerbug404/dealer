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
import { formatMoney, parseMoney } from "@/lib/money";
import {
  bulkProductsAction,
  previewBulkPricesAction,
  type BulkPreviewResult,
} from "@/modules/catalog/actions";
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

type Change =
  "category" | "status" | "featured" | "price" | "percent" | "listPrice" | "listPercent" | "delete";

/** A price list other than Retail, for the list price changes. */
export type BulkPriceList = { id: string; name: string };

type Preview = Extract<BulkPreviewResult, { ok: true }>;

const titles: Record<Change, string> = {
  category: "Set category",
  status: "Set status",
  featured: "Set featured",
  price: "Set Retail price",
  percent: "Change Retail price by percentage",
  listPrice: "Set list price",
  listPercent: "Change list prices by percentage",
  delete: "Delete",
};

/** The bar above the list while products are selected, with the bulk changes. */
export function BulkBar({
  slug,
  filters,
  categories,
  priceLists,
}: {
  slug: string;
  filters: Record<string, string>;
  categories: CategoryOption[];
  priceLists: BulkPriceList[];
}) {
  const selection = useSelection();
  const router = useRouter();
  const toast = useToast();
  const [change, setChange] = useState<Change | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // The preview of a list price change, for the exact request it was made for.
  const [preview, setPreview] = useState<{ key: string; result: Preview } | null>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  const size = selection.all ? selection.total : selection.selected.size;
  if (size === 0) return null;
  const everyOnPage = selection.pageIds.every((id) => selection.selected.has(id));

  function open(next: Change) {
    setError(null);
    setFieldError(null);
    setPreview(null);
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
      const percent = readPercent(data);
      if (typeof percent === "string") {
        invalid("percent", percent);
        return;
      }
      body = { kind: "percent", percent };
    } else if (change === "listPrice" || change === "listPercent") {
      const listId = String(data.get("list") ?? "");
      if (change === "listPrice") {
        const cents = parseMoney(String(data.get("price") ?? ""));
        if (cents === null) {
          invalid("price", "Enter a price such as 1250 or 1250.50.");
          return;
        }
        body = { kind: "listPrice", listId, cents };
      } else {
        const percent = readPercent(data);
        if (typeof percent === "string") {
          invalid("percent", percent);
          return;
        }
        body = { kind: "listPercent", listId, percent };
      }
    } else {
      body = { kind: "delete" };
    }
    const target = selection.all
      ? { kind: "filter", filters }
      : { kind: "ids", ids: [...selection.selected] };
    setError(null);
    setFieldError(null);
    const listChange = change === "listPrice" || change === "listPercent";
    const key = JSON.stringify([target, body]);
    if (listChange && preview?.key !== key) {
      // A list price change is shown first; the second press applies it.
      setPreview(null);
      startTransition(async () => {
        const result = await previewBulkPricesAction(slug, target, body).catch(() => null);
        if (!result || !result.ok) {
          setError(result?.error ?? "The preview did not load. Try again.");
          return;
        }
        setPreview({ key, result });
        // With nothing to apply the button goes away, so keep focus in the dialog.
        if (result.prices === 0) requestAnimationFrame(() => keepButton.current?.focus());
      });
      return;
    }
    startTransition(async () => {
      const result = await bulkProductsAction(slug, target, body).catch(() => null);
      if (!result || !result.ok) {
        setError(result?.error ?? "The change was not saved. Try again.");
        return;
      }
      setChange(null);
      setPreview(null);
      selection.clear();
      toast({
        tone: "success",
        title:
          result.prices !== undefined
            ? `Updated ${pricesText(result.prices)}`
            : `${change === "delete" ? "Deleted" : "Updated"} ${products(result.products)}`,
      });
      router.refresh();
    });
  }

  const deleting = change === "delete";
  const listChange = change === "listPrice" || change === "listPercent";
  const nothingToApply = listChange && preview !== null && preview.result.prices === 0;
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
            <DropdownMenuItem onSelect={() => open("price")}>{titles.price}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => open("percent")}>{titles.percent}</DropdownMenuItem>
            {priceLists.length > 0 ? (
              <>
                <DropdownMenuItem onSelect={() => open("listPrice")}>
                  {titles.listPrice}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => open("listPercent")}>
                  {titles.listPercent}
                </DropdownMenuItem>
              </>
            ) : null}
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
              : change === "listPercent"
                ? `Applies to the entered prices of ${products(size)}.`
                : `Applies to ${products(size)}${change === "price" || change === "percent" || change === "listPrice" ? ", every variant" : ""}.`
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
              {nothingToApply ? null : (
                <Button
                  type="submit"
                  form="bulk-change"
                  variant={deleting ? "danger" : "primary"}
                  disabled={pending}
                >
                  {pending
                    ? deleting
                      ? "Deleting"
                      : listChange && !preview
                        ? "Loading preview"
                        : "Saving"
                    : deleting
                      ? `Delete ${products(size)}`
                      : listChange
                        ? preview
                          ? `Apply to ${pricesText(preview.result.prices)}`
                          : "Preview changes"
                        : `Apply to ${products(size)}`}
                </Button>
              )}
            </>
          }
        >
          <form
            id="bulk-change"
            onSubmit={apply}
            // A changed value needs a new preview before it is applied.
            onChange={() => setPreview(null)}
            noValidate
          >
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
                  hint="Shown in the Featured section of your store home."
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
              {listChange ? (
                <Field id="bulk-list" label="Price list">
                  <Select name="list" defaultValue={priceLists[0]?.id}>
                    {priceLists.map((list) => (
                      <option key={list.id} value={list.id}>
                        {list.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
              {change === "listPrice" ? (
                <Field id="bulk-list-price" label="Price (Rs)" error={fieldError ?? undefined}>
                  <Input name="price" inputMode="decimal" autoComplete="off" required />
                </Field>
              ) : null}
              {change === "percent" || change === "listPercent" ? (
                <>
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
                  <p className="text-small text-text-secondary">
                    {change === "listPercent"
                      ? "Only entered prices change. Variants without one keep following the list's rule. "
                      : ""}
                    Each price is rounded to the cent. A priced variant never drops below{" "}
                    {"Rs\u00a00.01"}.
                  </p>
                </>
              ) : null}
              {listChange ? (
                <p role="status" className="sr-only">
                  {preview ? previewSummary(preview.result) : ""}
                </p>
              ) : null}
              {listChange && preview ? (
                <PricePreview result={preview.result} percent={change === "listPercent"} />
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

const pricesText = (value: number) => `${count.format(value)} ${value === 1 ? "price" : "prices"}`;

/** Reads the direction and percentage fields, or returns the message for a wrong value. */
function readPercent(data: FormData): number | string {
  const percent = parsePercent(String(data.get("percent") ?? ""));
  const lower = data.get("direction") === "lower";
  if (percent === null || percent === 0 || (lower && percent >= 100) || percent > 1000) {
    return lower
      ? "Enter a percentage above 0 and below 100, such as 10 or 12.5."
      : "Enter a percentage from 0.01 to 1,000, such as 10 or 12.5.";
  }
  return lower ? -percent : percent;
}

/** The one line announced when a preview arrives. */
function previewSummary(result: Preview): string {
  return result.prices === 0 ? "No prices change." : `${pricesText(result.prices)} will change.`;
}

/** What a list price change will do: how many prices, and the first few. */
function PricePreview({ result, percent }: { result: Preview; percent: boolean }) {
  if (result.prices === 0) {
    return (
      <p className="rounded-lg bg-muted px-4 py-3 text-body text-text">
        {percent
          ? "No prices change. None of these products has an entered price in this list."
          : "No prices change. Every variant already has this price."}
      </p>
    );
  }
  const more = result.prices > result.sample.length;
  return (
    <div className="flex flex-col gap-2">
      <p id="bulk-preview-summary" className="text-body text-text">
        {pricesText(result.prices)} will change
        {more ? `. The first ${count.format(result.sample.length)}:` : ":"}
      </p>
      <table className="w-full text-small" aria-describedby="bulk-preview-summary">
        <caption className="sr-only">Price changes</caption>
        <thead className="text-left text-text-secondary">
          <tr>
            <th scope="col" className="py-1 pr-3 font-medium">
              Product
            </th>
            <th scope="col" className="py-1 pr-3 text-right font-medium">
              Now
            </th>
            <th scope="col" className="py-1 text-right font-medium">
              New
            </th>
          </tr>
        </thead>
        <tbody>
          {result.sample.map((item, index) => (
            <tr key={index} className="border-t border-border">
              <td className="py-2 pr-3 text-text">
                {item.product}
                {item.variant ? (
                  <span className="block text-text-secondary">{item.variant}</span>
                ) : null}
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap text-text-secondary tabular-nums">
                {formatMoney(item.from)}
              </td>
              <td className="py-2 text-right font-medium whitespace-nowrap text-text tabular-nums">
                {formatMoney(item.to)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

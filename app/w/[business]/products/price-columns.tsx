"use client";

import { Columns3 } from "lucide-react";
import { createContext, use, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { formatMoney } from "@/lib/money";
import { Button } from "@/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/ui/dropdown-menu";

// Up to two price lists shown as extra columns in the products table (M3 ticket 4).
// The choice is kept in this browser, per person and business.

export const maxPriceColumns = 2;

export type PriceColumnList = { id: string; name: string };
/** Lowest and highest price of a product's variants in one list, in cents. */
export type PriceRange = { min: number; max: number };

type Chosen = { lists: PriceColumnList[]; setChosen: (ids: string[]) => void; ids: string[] };
const PriceColumnsContext = createContext<Chosen>({ lists: [], ids: [], setChosen: () => {} });

function storageKey(storeKey: string) {
  return `dealer:price-columns:${storeKey}`;
}

// The saved choice lives in localStorage. Reading it through useSyncExternalStore
// lets React switch to it while hydrating, without a visible extra render.
const changeEvent = "dealer:price-columns";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(changeEvent, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(changeEvent, onChange);
  };
}

function readSaved(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? "[]";
  } catch {
    return "[]";
  }
}

// Private browsing may refuse storage; the choice then lasts for this page view.
const unsaved = new Map<string, string>();

/** Holds the chosen price list columns for the table and the menu. */
export function PriceColumns({
  storeKey,
  lists,
  children,
}: {
  /** Business and person, so each keeps their own choice. */
  storeKey: string;
  lists: PriceColumnList[];
  children: ReactNode;
}) {
  const key = storageKey(storeKey);
  const saved = useSyncExternalStore(
    subscribe,
    () => unsaved.get(key) ?? readSaved(key),
    () => "[]",
  );
  const ids = useMemo(() => {
    let parsed: unknown = [];
    try {
      parsed = JSON.parse(saved);
    } catch {
      parsed = [];
    }
    const known = new Set(lists.map((list) => list.id));
    return Array.isArray(parsed)
      ? lists
          .filter((list) => parsed.includes(list.id) && known.has(list.id))
          .map((list) => list.id)
          .slice(0, maxPriceColumns)
      : [];
  }, [saved, lists]);

  function setChosen(next: string[]) {
    const text = JSON.stringify(next.slice(0, maxPriceColumns));
    try {
      window.localStorage.setItem(key, text);
      unsaved.delete(key);
    } catch {
      unsaved.set(key, text);
    }
    window.dispatchEvent(new Event(changeEvent));
  }

  return <PriceColumnsContext value={{ lists, ids, setChosen }}>{children}</PriceColumnsContext>;
}

/** Menu to choose up to two price lists to show as columns. Absent without lists. */
export function PriceColumnsMenu() {
  const { lists, ids, setChosen } = use(PriceColumnsContext);
  if (lists.length === 0) return null;
  const full = ids.length >= maxPriceColumns;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary">
          <Columns3 aria-hidden strokeWidth={1.5} />
          Show prices
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-w-xs">
        <DropdownMenuLabel>Show up to {maxPriceColumns} price lists</DropdownMenuLabel>
        {lists.map((list) => {
          const on = ids.includes(list.id);
          return (
            <DropdownMenuCheckboxItem
              key={list.id}
              checked={on}
              disabled={!on && full}
              onSelect={(event) => event.preventDefault()}
              onCheckedChange={(checked) =>
                setChosen(checked ? [...ids, list.id] : ids.filter((id) => id !== list.id))
              }
            >
              <span className="truncate">{list.name}</span>
            </DropdownMenuCheckboxItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function rangeText(range: PriceRange | undefined): ReactNode {
  if (!range) return "No price";
  if (range.min === range.max) {
    return <span className="whitespace-nowrap">{formatMoney(range.min)}</span>;
  }
  // Each amount stays whole; a range may wrap between them in narrow columns.
  return (
    <span className="whitespace-normal">
      <span className="whitespace-nowrap">{formatMoney(range.min)} –</span>{" "}
      <span className="whitespace-nowrap">{formatMoney(range.max)}</span>
    </span>
  );
}

/** Header cells for the chosen price lists. */
export function PriceColumnHeaders() {
  const { lists, ids } = use(PriceColumnsContext);
  return lists
    .filter((list) => ids.includes(list.id))
    .map((list) => (
      <th key={list.id} scope="col" className="px-3 py-3 text-right font-medium">
        <span className="block max-w-32 truncate">{list.name}</span>
      </th>
    ));
}

/** A product's price in each chosen list, as table cells. */
export function PriceColumnCells({ ranges }: { ranges: Record<string, PriceRange> }) {
  const { lists, ids } = use(PriceColumnsContext);
  return lists
    .filter((list) => ids.includes(list.id))
    .map((list) => (
      <td key={list.id} className="px-3 py-2 text-right text-body text-text tabular-nums">
        {rangeText(ranges[list.id])}
      </td>
    ));
}

/** A product's price in each chosen list, as lines for the phone layout. */
export function PriceColumnLines({ ranges }: { ranges: Record<string, PriceRange> }) {
  const { lists, ids } = use(PriceColumnsContext);
  const chosen = lists.filter((list) => ids.includes(list.id));
  if (chosen.length === 0) return null;
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1 text-small">
      {chosen.map((list) => (
        <div key={list.id} className="flex gap-1">
          <dt className="text-text-secondary">{list.name}</dt>
          <dd className="text-text tabular-nums">{rangeText(ranges[list.id])}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Wraps the table so cells can react to the choice: the Category column makes
 * room for price list columns.
 */
export function PriceColumnsArea({ children }: { children: ReactNode }) {
  const { ids } = use(PriceColumnsContext);
  return (
    <div className="group/prices" data-no-price-columns={ids.length === 0 ? "" : undefined}>
      {children}
    </div>
  );
}

/** A price or a price range, wrapping between the two amounts in narrow columns. */
export function PriceRangeText({ range }: { range: PriceRange }) {
  return rangeText(range);
}

/** "Retail" label for the phone layout, shown once other lists' prices show. */
export function RetailLabel() {
  const { ids } = use(PriceColumnsContext);
  return ids.length > 0 ? <span className="text-small text-text-secondary">Retail </span> : null;
}

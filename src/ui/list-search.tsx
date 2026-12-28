import { Search } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button, buttonClasses } from "./button";
import { SearchInput } from "./input";

/**
 * Search and filters above a list, as a form that changes the address.
 * It sits between the tabs and the list.
 */
export function ListSearch({
  label,
  action,
  hidden,
  defaultValue,
  maxLength,
  placeholder,
  clearHref,
  children,
}: {
  /** What the form searches: "Search orders". */
  label: string;
  action: string;
  /** Values the search keeps, such as the tab. */
  hidden?: Record<string, string>;
  defaultValue: string;
  maxLength: number;
  placeholder: string;
  /** Shows Clear, which leads here. */
  clearHref?: string | null;
  /** More filters, after the search box. */
  children?: ReactNode;
}) {
  return (
    <form
      action={action}
      method="get"
      role="search"
      aria-label={label}
      className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center"
    >
      {Object.entries(hidden ?? {}).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <SearchInput
        key={defaultValue}
        name="q"
        aria-label={label}
        defaultValue={defaultValue}
        maxLength={maxLength}
        placeholder={placeholder}
        className="sm:w-80"
      />
      {children}
      <div className="flex gap-3">
        <Button type="submit" variant="secondary">
          <Search aria-hidden strokeWidth={1.5} />
          Search
        </Button>
        {clearHref ? (
          <Link href={clearHref} className={buttonClasses({ variant: "ghost" })}>
            Clear
          </Link>
        ) : null}
      </div>
    </form>
  );
}

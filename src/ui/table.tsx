import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

// Tables sit in a Card. Below 1,024 px a RowList shows the same rows instead.

/** `caption` names the table for screen readers. */
export function Table({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <table className="hidden w-full text-left lg:table">
      <caption className="sr-only">{caption}</caption>
      {children}
    </table>
  );
}

/** The heading row. Its children are `Th`. */
export function TableHead({ children }: { children: ReactNode }) {
  return (
    <thead className="border-b border-border bg-bg text-small text-text-secondary">
      <tr>{children}</tr>
    </thead>
  );
}

type CellProps = {
  /** Numbers and money: right-aligned, in tabular figures, "Rs" never apart from its number. */
  numeric?: boolean;
};

const cellClasses = (numeric?: boolean) =>
  cn(
    // Closer together from 1,024 to 1,280 px, where the sidebar leaves the least room.
    "px-2 first:pl-5 last:pr-5 xl:px-3 xl:first:pl-5 xl:last:pr-5",
    numeric && "text-right whitespace-nowrap tabular-nums",
  );

export function Th({ numeric, className, ...props }: ComponentProps<"th"> & CellProps) {
  return (
    <th
      scope="col"
      className={cn(cellClasses(numeric), "py-3 font-medium", className)}
      {...props}
    />
  );
}

export function TableBody({ children }: { children: ReactNode }) {
  return <tbody className="divide-y divide-border text-body text-text">{children}</tbody>;
}

export function TableRow({ className, ...props }: ComponentProps<"tr">) {
  return <tr className={cn("h-16", className)} {...props} />;
}

export function Td({ numeric, className, ...props }: ComponentProps<"td"> & CellProps) {
  return <td className={cn(cellClasses(numeric), "py-2", className)} {...props} />;
}

/** The rows on phones and tablets. */
export function RowList({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-border lg:hidden">{children}</ul>;
}

/** Class names for a row that is one link, in a `RowList`. */
export const rowLinkClasses = "flex items-start justify-between gap-4 px-4 py-3 hover:bg-bg";

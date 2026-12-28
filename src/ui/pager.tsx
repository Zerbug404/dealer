import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { buttonClasses } from "./button";

const count = new Intl.NumberFormat("en-US");

function PageLink({ href, next }: { href: string; next: boolean }) {
  const Icon = next ? ChevronRight : ChevronLeft;
  return (
    <Link
      href={href}
      aria-label={next ? "Next page" : "Previous page"}
      className={buttonClasses({ variant: "secondary", className: "w-touch px-0 sm:w-10" })}
    >
      <Icon aria-hidden strokeWidth={1.5} />
    </Link>
  );
}

/** Under a list: "Showing 1–25 of 60 orders", with links to the pages around this one. */
export function Pager({
  page,
  pageSize,
  shown,
  total,
  one,
  many,
  hrefFor,
}: {
  page: number;
  pageSize: number;
  /** Rows on this page. */
  shown: number;
  total: number;
  one: string;
  many: string;
  hrefFor: (page: number) => string;
}) {
  const first = (page - 1) * pageSize + 1;
  return (
    <div className="flex min-h-touch items-center justify-end gap-2 border-t border-border px-4 py-3 sm:px-5">
      <span className="mr-auto text-body text-text-secondary tabular-nums">
        Showing {count.format(first)}–{count.format(first + shown - 1)} of {count.format(total)}{" "}
        {total === 1 ? one : many}
      </span>
      {page > 1 ? <PageLink href={hrefFor(page - 1)} next={false} /> : null}
      {page * pageSize < total ? <PageLink href={hrefFor(page + 1)} next /> : null}
    </div>
  );
}

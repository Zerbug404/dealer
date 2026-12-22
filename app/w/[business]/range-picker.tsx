import Link from "next/link";
import { cn } from "@/lib/cn";
import { rangeDays, type RangeDays } from "@/lib/ranges";

/** 7, 30 or 90 days, as links (the Overview and Analytics). */
export function RangePicker({
  days,
  hrefFor,
}: {
  days: RangeDays;
  hrefFor: (days: RangeDays) => string;
}) {
  return (
    <nav aria-label="Date range">
      <ul className="inline-flex rounded-md border border-border bg-surface p-1">
        {rangeDays.map((option) => {
          const active = option === days;
          return (
            <li key={option}>
              <Link
                href={hrefFor(option)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex h-touch items-center rounded-sm px-3 text-body font-medium whitespace-nowrap",
                  active ? "bg-brand-50 text-brand-700" : "text-text-secondary hover:text-text",
                )}
              >
                {option} days
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

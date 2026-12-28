import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Skeleton } from "./skeleton";

// One layout for every page of a signed-in area (decision 0038): the header, then tabs,
// filters and content, all as wide as the frame. Forms sit in a readable column inside it.

/** The blocks of a page, top to bottom. */
export function Page({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-6">{children}</div>;
}

type PageHeaderProps = {
  title: ReactNode;
  /** One line on what the page is for. */
  description?: ReactNode;
  /** The page this one belongs to, when it is not in the menu. */
  back?: { href: string; label: ReactNode };
  /** A status beside the title. */
  badge?: ReactNode;
  /** Buttons and links for the whole page, the primary one last. */
  actions?: ReactNode;
  /** Lets a dialog move focus to the title after its row is gone. */
  titleId?: string;
};

/** The title on the left and its actions on the right, or below it on phones. */
export function PageHeader({ title, description, back, badge, actions, titleId }: PageHeaderProps) {
  return (
    <div className="flex flex-col gap-2">
      {back ? (
        <Link
          href={back.href}
          className="inline-flex min-h-touch items-center gap-1 self-start rounded-sm text-small font-medium text-text-secondary hover:text-text sm:min-h-6"
        >
          <ArrowLeft aria-hidden strokeWidth={1.5} className="size-4" />
          {back.label}
        </Link>
      ) : null}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1 sm:min-w-60 sm:flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1
              id={titleId}
              tabIndex={titleId ? -1 : undefined}
              className={cn(
                "min-w-0 text-title font-semibold break-words text-text",
                titleId && "outline-none",
              )}
            >
              {title}
            </h1>
            {badge}
          </div>
          {description ? (
            <p className="max-w-prose text-body text-text-secondary">{description}</p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex flex-wrap gap-3 max-sm:*:grow sm:justify-end">{actions}</div>
        ) : null}
      </div>
    </div>
  );
}

/** A readable width for forms and settings, from the left edge of the page. */
export function PageColumn({ children }: { children: ReactNode }) {
  return <div className="flex max-w-3xl flex-col gap-6">{children}</div>;
}

/** The loading state of a page, with the parts it is going to have. */
export function PageSkeleton({
  label,
  action,
  tabs,
  filters,
  children,
}: {
  /** Read out while the page loads: "Loading orders". */
  label: string;
  action?: boolean;
  tabs?: boolean;
  filters?: boolean;
  /** Placeholders for the content. A list when left out. */
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-6" role="status" aria-busy="true" aria-label={label}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <Skeleton className="h-9 w-44" />
          <Skeleton className="h-5 w-80 max-w-full" />
        </div>
        {action ? <Skeleton className="h-touch w-full rounded-md sm:h-10 sm:w-36" /> : null}
      </div>
      {tabs ? <Skeleton className="h-touch w-96 max-w-full rounded-md" /> : null}
      {filters ? <Skeleton className="h-touch w-full max-w-xl rounded-md sm:h-10" /> : null}
      {children ?? (
        <div className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
          {[0, 1, 2, 3, 4].map((key) => (
            <div key={key} className="flex h-16 items-center gap-6 px-5">
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 w-24" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { Card, CardBody, CardHeader } from "@/ui/card";

export type StorePart = {
  title: string;
  /** What it is now, in a few words, from saved data. */
  now: string;
  href: string;
};

/** Everything that makes up the store and is set on another page, with a way there. */
export function StoreParts({ parts }: { parts: StorePart[] }) {
  return (
    <Card>
      <CardHeader title="Your store" description="These are set on their own pages." />
      <CardBody className="pt-3 sm:pt-3">
        <ul className="-mx-3 grid gap-x-4 md:grid-cols-2">
          {parts.map((part) => (
            <li key={part.title}>
              <Link
                href={part.href}
                className="flex min-h-14 items-center gap-3 rounded-md px-3 py-2 hover:bg-bg"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-body font-medium text-text">{part.title}</span>
                  <span className="text-small break-words text-text-secondary tabular-nums">
                    {part.now}
                  </span>
                </span>
                <ChevronRight
                  aria-hidden
                  className="size-5 shrink-0 text-text-secondary"
                  strokeWidth={1.5}
                />
              </Link>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

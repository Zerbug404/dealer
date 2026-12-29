import Link from "next/link";

/** Shown when a change needs a fresh authenticator code. `next` is the page to come back to. */
export function EnterCode({ next }: { next: string }) {
  return (
    <Link
      href={`/account/two-step?next=${encodeURIComponent(next)}`}
      className="inline-flex min-h-touch items-center self-start text-body text-accent underline underline-offset-4"
    >
      Enter code
    </Link>
  );
}

"use client";

import { UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { signInPath } from "@/lib/auth-paths";
import { publicStorePath } from "@/lib/store-path";

/** Opens the person's workspace; a guest signs in and comes back to the same page. */
export function AccountLink({
  signedIn,
  buyingAs,
}: {
  signedIn: boolean;
  /** The business their orders are for, when there is one. */
  buyingAs: string | null;
}) {
  const pathname = publicStorePath(usePathname());
  const search = useSearchParams().toString();
  return (
    <Link
      href={signedIn ? "/w" : signInPath(search ? `${pathname}?${search}` : pathname)}
      prefetch={false}
      className="flex min-h-touch items-center gap-2 rounded-md px-3 text-body font-medium text-text transition-colors hover:bg-muted"
    >
      <UserRound aria-hidden className="size-5.5 shrink-0" strokeWidth={1.5} />
      {buyingAs ? (
        <span className="flex max-w-40 flex-col">
          <span className="text-small font-normal text-text-secondary">Buying as </span>
          <span className="truncate" title={buyingAs}>
            {buyingAs}
          </span>
        </span>
      ) : signedIn ? (
        "Account"
      ) : (
        "Sign in"
      )}
    </Link>
  );
}

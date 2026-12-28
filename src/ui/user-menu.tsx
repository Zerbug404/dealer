"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";
import { Avatar } from "./avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./dropdown-menu";

export type MenuUser = { name: string; email: string | null; avatarUrl: string | null };

/** Who is signed in, a few links of theirs, and Sign out. */
export function UserMenu({
  user,
  role,
  links,
  signOut,
}: {
  user: MenuUser;
  /** What the person is here, such as "Owner". */
  role: string;
  links: { href: string; label: string }[];
  signOut: () => Promise<void>;
}) {
  const signOutForm = useRef<HTMLFormElement>(null);
  return (
    <>
      <form ref={signOutForm} action={signOut} hidden />
      <DropdownMenu>
        <DropdownMenuTrigger className="flex min-h-touch items-center gap-3 rounded-md px-2 transition-colors hover:bg-muted">
          <span aria-hidden className="contents">
            <Avatar name={user.name} src={user.avatarUrl} size="sm" />
          </span>
          <span className="sr-only">Account menu: </span>
          {/* On phones only the avatar shows; the name and role are still read out. */}
          <span className="sr-only min-w-0 flex-col text-left sm:not-sr-only sm:flex">
            <span className="max-w-48 truncate text-body font-medium text-text">{user.name}</span>
            <span className="text-small text-text-secondary">{role}</span>
          </span>
          <ChevronDown aria-hidden className="size-5 text-text-secondary" strokeWidth={1.5} />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel className="max-w-64 truncate">{user.email}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {links.map(({ href, label }) => (
            <DropdownMenuItem key={href} asChild>
              <Link href={href}>{label}</Link>
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onSelect={() => signOutForm.current?.requestSubmit()}>
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

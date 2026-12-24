import type { Metadata } from "next";
import Link from "next/link";
import { buttonClasses } from "@/ui/button";
import { StatusPage } from "@/ui/status-page";

export const metadata: Metadata = { title: "Page not found · Dealer" };

/** Also shown for a business the person does not belong to, so it reveals nothing about it. */
export default function NotFound() {
  return (
    <StatusPage
      title="Page not found"
      description="The link may be wrong, or the page is not available to your account."
    >
      <Link href="/w" className={buttonClasses()}>
        Go to your workspace
      </Link>
      <Link href="/" className={buttonClasses({ variant: "ghost" })}>
        Home
      </Link>
    </StatusPage>
  );
}

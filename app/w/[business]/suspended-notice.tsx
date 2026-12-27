import Link from "next/link";
import { contactEmail } from "@/lib/site";
import { signOut } from "@/modules/accounts/auth-actions";
import { Button, buttonClasses } from "@/ui/button";
import { StatusPage } from "@/ui/status-page";

/** Shown to members of a suspended business in place of its whole workspace. */
export function SuspendedNotice({
  name,
  otherBusiness,
}: {
  name: string;
  /** An active business the person can open instead. */
  otherBusiness: { slug: string; name: string } | null;
}) {
  const email = contactEmail();
  return (
    <StatusPage
      title="This business is suspended"
      description={
        <>
          {name} and its store are closed for now. Its products, orders and bills are kept. Buyers
          can still open their orders by signing in or entering the order&apos;s WhatsApp number.
          {email ? (
            <>
              {" "}
              Questions? Write to{" "}
              <a href={`mailto:${email}`} className="text-brand-600 underline">
                {email}
              </a>
              .
            </>
          ) : null}
        </>
      }
    >
      {otherBusiness ? (
        <Link href={`/w/${otherBusiness.slug}`} className={buttonClasses({ className: "min-w-0" })}>
          <span className="truncate">Open {otherBusiness.name}</span>
        </Link>
      ) : null}
      <form action={signOut} className="shrink-0">
        <Button type="submit" variant="secondary" className="w-full">
          Sign out
        </Button>
      </form>
    </StatusPage>
  );
}

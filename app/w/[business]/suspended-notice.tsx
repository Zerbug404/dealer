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
      description={`${name} and its store are closed for now. Its products, orders and bills are kept, and order links still open for buyers.${email ? ` Questions? Write to ${email}.` : ""}`}
    >
      {otherBusiness ? (
        <Link href={`/w/${otherBusiness.slug}`} className={buttonClasses()}>
          Open {otherBusiness.name}
        </Link>
      ) : null}
      <form action={signOut}>
        <Button type="submit" variant="secondary" className="w-full">
          Sign out
        </Button>
      </form>
    </StatusPage>
  );
}

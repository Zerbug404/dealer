import type { Metadata } from "next";
import { emailConfigured } from "@/lib/email";
import { LegalList, LegalPage, LegalSection } from "../legal";

export const metadata: Metadata = { title: "Privacy · DEALER" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="20 Dec 2026">
      <LegalSection title="Summary">
        <p>
          DEALER keeps the personal data it needs to run your account and your business&apos;s
          workspace, and nothing more. We do not sell personal data or use it for advertising. This
          policy follows Sri Lanka&apos;s Personal Data Protection Act, No. 9 of 2022.
        </p>
      </LegalSection>

      <LegalSection title="What we collect">
        <LegalList>
          <li>
            <strong className="font-medium">From Google when you sign in:</strong> your name, email
            address and profile picture.
          </li>
          <li>
            <strong className="font-medium">About your business:</strong> the details you enter,
            such as its name, legal name, address, city, WhatsApp number, description and logo.
          </li>
          <li>
            <strong className="font-medium">About your team:</strong> who belongs to which business,
            with which role, and the invite links owners create (we keep only a scrambled form of
            each link).
          </li>
          <li>
            <strong className="font-medium">To keep you signed in:</strong> a session cookie. We do
            not use advertising or tracking cookies.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title="How we use it">
        <LegalList>
          <li>to sign you in and show you only the businesses you belong to;</li>
          <li>to show your business&apos;s details to its team;</li>
          <li>to keep the service secure and fix problems.</li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Who else handles it">
        <p>We use these providers to run DEALER. They process data only on our instructions:</p>
        <LegalList>
          <li>Supabase, for the database, sign-in and file storage, in Singapore;</li>
          <li>Google, for sign-in;</li>
          {emailConfigured() ? <li>Resend, for sending emails about new orders;</li> : null}
          <li>Vercel, for hosting the website.</li>
        </LegalList>
        <p>
          These services are outside Sri Lanka: Supabase stores data in Singapore, and Vercel serves
          the site from its global network, so your data is transferred abroad.
        </p>
      </LegalSection>

      <LegalSection title="Who can see what">
        <LegalList>
          <li>
            Members of a business see its details and its team, including each member&apos;s name
            and email address.
          </li>
          <li>Other businesses cannot see your business&apos;s workspace.</li>
          <li>When stores open, anyone will be able to see a business&apos;s name and logo.</li>
        </LegalList>
      </LegalSection>

      <LegalSection title="How long we keep it">
        <p>
          We keep your account while you use DEALER. Business records stay while the business is
          active. When you ask us to delete your personal data (at the contact address below), we
          remove it or replace it with &quot;Deleted customer&quot; where a business must keep the
          record of a sale.
        </p>
      </LegalSection>

      <LegalSection title="Your rights">
        <p>
          You can ask us, at the contact address below, to see the personal data we hold about you,
          to correct it, to delete it, or to object to how we use it. Owners can change their
          business&apos;s details in Settings. You can also complain to the Data Protection
          Authority of Sri Lanka.
        </p>
      </LegalSection>
    </LegalPage>
  );
}

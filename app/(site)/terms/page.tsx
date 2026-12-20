import type { Metadata } from "next";
import { LegalList, LegalPage, LegalSection } from "../legal";

export const metadata: Metadata = { title: "Terms · DEALER" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of use" updated="20 Dec 2026">
      <LegalSection title="What DEALER is">
        <p>
          DEALER is an online service that businesses use to sell to other businesses. Today it
          gives each business a workspace for its team; stores where buyers place orders are being
          built. These terms apply to everyone who signs in.
        </p>
        <p>
          DEALER is in a pilot. Features change often and some are not built yet. We may change or
          stop parts of the service, and we will tell businesses before a change that affects their
          data.
        </p>
      </LegalSection>

      <LegalSection title="Your account">
        <LegalList>
          <li>
            You sign in with your Google account. Keep it secure; actions taken while you are signed
            in are treated as yours.
          </li>
          <li>You must be at least 18 and allowed to act for the business you create or join.</li>
          <li>
            The person who creates a business is its owner. Owners can invite owners and staff with
            a link. Anyone who opens an unused link can join with its role, so share links only with
            the person they are for. A link works once; staff links expire after 7 days and owner
            links after 24 hours.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Your business and its content">
        <LegalList>
          <li>
            Your business owns the details, logos, products, prices and orders it puts into DEALER.
            You give us permission to store and show them only to run the service for you.
          </li>
          <li>
            You are responsible for what your business publishes: that it is accurate, legal, and
            that you have the right to use any names, images and logos.
          </li>
          <li>
            Your business is responsible for its sales, prices, taxes, delivery and dealings with
            its buyers. DEALER is not a party to those sales.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Acceptable use">
        <p>Do not use DEALER to:</p>
        <LegalList>
          <li>sell goods or services that are illegal in Sri Lanka or where your buyers are;</li>
          <li>
            publish content that is false, misleading, or infringes someone else&apos;s rights;
          </li>
          <li>
            try to reach another business&apos;s data, overload the service, or get around its
            limits and security.
          </li>
        </LegalList>
        <p>
          We may suspend a business that breaks these terms. A suspended business&apos;s workspace
          and store are closed while we look into it, and we will tell its owners why.
        </p>
      </LegalSection>

      <LegalSection title="Fees">
        <p>
          The pilot is free. Before any fee applies, we will publish the price and ask each business
          to agree to it. Nothing is charged without that agreement.
        </p>
      </LegalSection>

      <LegalSection title="Liability">
        <p>
          We work to keep DEALER available and your data safe, but during the pilot the service is
          provided as it is, without guarantees of availability. To the extent the law allows, we
          are not liable for lost sales or profits caused by the service being unavailable. Nothing
          in these terms limits rights you have under Sri Lankan law that cannot be limited.
        </p>
      </LegalSection>

      <LegalSection title="Ending">
        <p>
          You can stop using DEALER at any time. An owner can ask us, at the contact address below,
          to close their business; we will send them a copy of its data first if they ask. These
          terms are governed by the laws of Sri Lanka.
        </p>
      </LegalSection>
    </LegalPage>
  );
}

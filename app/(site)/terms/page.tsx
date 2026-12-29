import type { Metadata } from "next";
import { operator } from "@/lib/site";
import { LegalList, LegalPage, LegalSection } from "../legal";

export const metadata: Metadata = {
  title: "Terms · Dealer",
  description: "The terms for businesses and buyers who use DEALER, the B2B commerce platform.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <LegalPage title="Terms of use" updated="29 Dec 2026">
      <LegalSection title="What DEALER is">
        <p>
          DEALER is an online service that businesses use to sell to and buy from other businesses.
          Each business gets a workspace for its team. A business that sells also has a store where
          buyers place orders. These terms apply to everyone who signs in or orders from a store.
        </p>
        <p>
          DEALER is in an invite-only beta. Features change often and some are not built yet. We may
          change or stop parts of the service, and we will tell businesses before a change that
          affects their data.
        </p>
        <p>
          During the beta we choose which businesses can sell, and when a new store opens to buyers.
          We may close a store. Its existing orders and bills stay available.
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

      <LegalSection title="Customer details in your store">
        <p>
          Your business decides how it uses the details its buyers give, and is responsible for that
          under Sri Lanka&apos;s Personal Data Protection Act. We handle those details for your
          business, for as long as it uses DEALER. They are names, WhatsApp numbers, shop names,
          delivery addresses, notes and orders. We will:
        </p>
        <LegalList>
          <li>use them only to run your store and as your business instructs us;</li>
          <li>keep them confidential and protect them;</li>
          <li>
            use the providers named in the privacy policy, and stay responsible to you for how they
            handle these details;
          </li>
          <li>help you answer a buyer who asks about their details;</li>
          <li>tell you without delay if we learn that they were leaked or lost;</li>
          <li>
            give your business a copy if it asks when it leaves, then delete them, except what the
            law makes us keep and the purchase history of buyers with their own DEALER account;
          </li>
          <li>give you the information you need to check that we do this.</li>
        </LegalList>
        <p>
          Use buyers&apos; details only to handle their orders and stay in touch about them, unless
          they agree to more.
        </p>
      </LegalSection>

      <LegalSection title="Orders">
        <LegalList>
          <li>
            An order is a request to the store. Nothing is sold until the store confirms it, and the
            store may change or decline it.
          </li>
          <li>
            You pay the store directly, in the way you agree with it. DEALER does not take payments,
            deliver goods or handle returns.
          </li>
          <li>
            Give your own name and number when you order, and order only what you mean to buy.
          </li>
          <li>
            Trade prices are for the business a store approved. Do not pass them on without the
            store&apos;s permission. The store can end that access at any time.
          </li>
          <li>Bills are issued by the store, which is responsible for what they say.</li>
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
          Buying and demo access are free. Selling is a paid plan. Before any fee applies, we will
          tell each business the price and ask it to agree. Nothing is charged without that
          agreement.
        </p>
      </LegalSection>

      <LegalSection title="Liability">
        <p>
          We work to keep DEALER available and your data safe, but during the beta the service is
          provided as it is, without guarantees of availability. To the extent the law allows, we
          are not liable for lost sales or profits caused by the service being unavailable. Nothing
          in these terms limits rights you have under Sri Lankan law that cannot be limited.
        </p>
      </LegalSection>

      <LegalSection title="When DEALER becomes a company">
        <p>
          We plan to move DEALER to a private limited company owned by {operator.name}. You agree
          that we may transfer these terms, your account and your data to that company so that it
          can keep running DEALER for you. We will email account holders its name and the date at
          least 14 days before.
        </p>
        <p>
          Your sign-in, store, orders and links stay the same. If you do not want to move, you can
          ask us to close your account or business before that date. Moving does not start any fee.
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

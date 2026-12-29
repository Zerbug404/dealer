import type { Metadata } from "next";
import { operator } from "@/lib/site";
import { LegalList, LegalPage, LegalSection } from "../legal";

export const metadata: Metadata = {
  title: "Privacy · Dealer",
  description: "What DEALER stores about businesses and buyers, why, and how to have it removed.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="29 Dec 2026">
      <LegalSection title="Summary">
        <p>
          DEALER keeps the personal data it needs to run accounts, stores and orders, and nothing
          more. We do not sell personal data or use it for advertising. The law that applies is Sri
          Lanka&apos;s Personal Data Protection Act, No. 9 of 2022.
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
            <strong className="font-medium">When you order from a store:</strong> your name and
            WhatsApp number, and if you give them, your shop name, delivery address and note, with
            what you ordered. You do not need an account to order. Without your name and number, the
            store cannot take the order.
          </li>
          <li>
            <strong className="font-medium">When you ask a store for trade prices:</strong> which
            business you ask for, your message and the answer.
          </li>
          <li>
            <strong className="font-medium">When you register for the beta:</strong> your name,
            Google email address, business name, WhatsApp number and city, whether you want to sell
            or buy, and your business type if you choose one. Registering does not create an
            account.
          </li>
          <li>
            <strong className="font-medium">When we invite you to sell:</strong> your email address,
            to match the invitation to your Google account.
          </li>
          <li>
            <strong className="font-medium">When you visit a store:</strong> counts of visits,
            product views, carts, checkouts and orders, under a random number that changes after 30
            minutes without activity. We do not store your name, number or internet address with
            them. If you order, the order keeps the same random number so it can be counted with the
            visit. Stores cannot see that number.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Cookies and your browser">
        <p>We do not use advertising cookies or follow you to other websites. We use:</p>
        <LegalList>
          <li>a cookie that keeps you signed in;</li>
          <li>a cookie that remembers which of your businesses you are buying for;</li>
          <li>a cookie with the random number for a store&apos;s visit counts;</li>
          <li>
            a cookie that opens your order again on the device you ordered with, for 90 days, or
            where you entered its WhatsApp number, for 7 days;
          </li>
          <li>
            your browser&apos;s own storage for your cart and for some display and import choices in
            the workspace. We read the cart to show current prices, and save it only when you order.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title="How we use it">
        <LegalList>
          <li>to sign you in and show you only the businesses you belong to;</li>
          <li>to show your business&apos;s details to its team;</li>
          <li>to pass your order to the store, and show you its progress and bill;</li>
          <li>
            to tell a store&apos;s team about new orders, and its owners about trade price requests;
          </li>
          <li>to show a store how many visits and orders it gets;</li>
          <li>
            to choose who joins the beta, invite them, and contact them on WhatsApp or by email
            about it. We do not use a registration for anything else;
          </li>
          <li>to keep the service secure and fix problems.</li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Our legal reasons">
        <LegalList>
          <li>
            <strong className="font-medium">To provide what you asked for:</strong> signing you in,
            running your business&apos;s workspace and store, passing on orders and trade price
            requests, answering a beta registration, matching invitations, and sending emails about
            them.
          </li>
          <li>
            <strong className="font-medium">Our legitimate interests:</strong> keeping DEALER
            secure, fixing problems, checking that a guest or someone registering is a person, and
            counting store visits without naming anyone.
          </li>
          <li>
            <strong className="font-medium">A legal duty:</strong> keeping or giving records when
            the law requires it.
          </li>
        </LegalList>
        <p>
          A store decides how it uses the details its buyers give it. We handle them for the store.
          We are responsible for account details and for how DEALER itself works.
        </p>
      </LegalSection>

      <LegalSection title="Who else handles it">
        <p>
          We use these providers to run DEALER. They handle personal data to provide their service
          to us. Google and Cloudflare also handle some of it under their own privacy policies:
        </p>
        <LegalList>
          <li>Supabase, for the database, sign-in and file storage, in Singapore;</li>
          <li>Google, for sign-in;</li>
          <li>Vercel, for hosting the website;</li>
          <li>Hostinger, for emails you send to our support address;</li>
          <li>
            Cloudflare, to check that a guest at checkout, or someone registering for the beta, is a
            person. It sees your internet address and details of your browser, and also uses them to
            improve that check;
          </li>
          <li>
            Resend, for emails to a store&apos;s team about new orders, which include the
            customer&apos;s name and the order total, and to its owners about trade price requests,
            which include the business&apos;s name. It also sends emails about opening a store, and
            invitations to our demo;
          </li>
          <li>
            Sentry, for reports when something breaks. We remove personal details from them before
            they are sent.
          </li>
        </LegalList>
        <p>
          These services are outside Sri Lanka: Supabase stores data in Singapore, and the others
          work from other countries, so your data is transferred abroad.
        </p>
        <p>
          When you send an order, WhatsApp opens on your device with a message to the store. What
          you send there is covered by WhatsApp&apos;s own policy.
        </p>
      </LegalSection>

      <LegalSection title="Who can see what">
        <LegalList>
          <li>
            Members of a business see its details and its team, including each member&apos;s name
            and email address.
          </li>
          <li>Other businesses cannot see your business&apos;s workspace.</li>
          <li>
            Anyone can see an open store: the business&apos;s name, type, logo, city, WhatsApp
            number, products, and its description and address if entered.
          </li>
          <li>
            The team of the store you order from sees your order and the details you gave. They are
            responsible for how they use them to deliver and stay in touch.
          </li>
          <li>
            The link to an order shows anyone who has it the store, the order&apos;s status, its
            products and quantities, and the first letter of your name. Prices show too, unless they
            are business prices or have a discount.
          </li>
          <li>
            Your name, number, address, note and bill open only for you and the store&apos;s team:
            on the device you ordered with, after signing in, or after entering the order&apos;s
            WhatsApp number. An order for a business opens for its members when they sign in.
          </li>
          <li>
            The owners of a store you ask for trade prices see your business&apos;s name, type, city
            and WhatsApp number, and your message, so that they can check who is asking. They see
            the number while your request waits and while they give you access.
          </li>
          <li>
            A few DEALER staff can see business details, team members and stores, to help, to invite
            sellers, and to open, close or suspend a store or business. They can also see beta
            registrations. Every change they make is recorded.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title="How long we keep it">
        <p>
          We keep your account while you use DEALER. Business records, orders and bills stay while
          the business is active, because a business must keep its records of sales. A store&apos;s
          owner can remove a guest&apos;s details from its orders and bills: they are replaced with
          &quot;Deleted customer&quot; and the totals stay. Ask the store, or ask us at the contact
          address below. For an order placed for a business, or for your account, ask us at the same
          address. If a store leaves DEALER, your account and your own purchase history stay.
        </p>
        <p>
          We delete a beta registration when you ask us to, and every registration within 30 days
          after the beta ends.
        </p>
      </LegalSection>

      <LegalSection title="When DEALER becomes a company">
        <p>
          We plan to move DEALER to a private limited company owned by {operator.name}. That company
          will then be responsible for the personal data described here, for the same uses. We will
          email account holders its name and the date at least 14 days before, and update this page.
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

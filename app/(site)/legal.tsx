import { contactEmail, operator } from "@/lib/site";

/** Shared layout for the terms and privacy pages. */
export function LegalPage({
  title,
  updated,
  children,
}: {
  title: string;
  updated: string;
  children: React.ReactNode;
}) {
  const email = contactEmail();
  return (
    <main id="content" tabIndex={-1} className="px-4 py-12 sm:px-6">
      <article className="mx-auto flex w-full max-w-2xl flex-col gap-8">
        <header className="flex flex-col gap-2">
          <h1 className="text-title font-semibold text-text">{title}</h1>
          <p className="text-body text-text-secondary">
            Interim version for the invite-only beta. Last updated {updated}.
          </p>
        </header>
        <LegalSection title="Who runs DEALER">
          <p>
            DEALER is run by {operator.name}, an individual trading as {operator.tradingAs},{" "}
            {operator.place}. &quot;We&quot; and &quot;us&quot; on this page mean {operator.name}.
            DEALER is not a company yet.
          </p>
        </LegalSection>
        {children}
        <LegalSection title="Contact">
          {email ? (
            <p>
              Write to{" "}
              <a href={`mailto:${email}`} className="text-brand-600 underline">
                {email}
              </a>
              .
            </p>
          ) : (
            <p>The contact address is added before launch.</p>
          )}
        </LegalSection>
      </article>
    </main>
  );
}

export function LegalSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 text-body-lg text-text">
      <h2 className="text-title-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function LegalList({ children }: { children: React.ReactNode }) {
  return <ul className="flex list-disc flex-col gap-2 pl-5">{children}</ul>;
}

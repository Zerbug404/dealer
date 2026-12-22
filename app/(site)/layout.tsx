import Link from "next/link";
import { Logo } from "@/ui/logo";

const linkClasses =
  "inline-flex min-h-touch items-center rounded-sm text-body text-text-secondary underline-offset-2 hover:text-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600";

/** Public pages: the landing page, terms and privacy. */
export default function SiteLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link
            href="/"
            className="inline-flex min-h-touch items-center rounded-sm text-brand-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          >
            <Logo />
          </Link>
          <Link href="/sign-in" className={linkClasses}>
            Sign in
          </Link>
        </div>
      </header>
      <div className="flex flex-1 flex-col">{children}</div>
      <footer className="border-t border-border">
        <nav
          aria-label="Legal"
          className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-6 sm:px-6"
        >
          <span className="text-body text-text-secondary">DEALER</span>
          <Link href="/terms" className={linkClasses}>
            Terms
          </Link>
          <Link href="/privacy" className={linkClasses}>
            Privacy
          </Link>
        </nav>
      </footer>
    </div>
  );
}

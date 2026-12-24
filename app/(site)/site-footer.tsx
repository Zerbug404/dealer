import Link from "next/link";
import { contactEmail } from "@/lib/site";
import { Logo } from "@/ui/logo";
import { footer, site } from "./content";
import { CopyrightYear } from "./copyright-year";
import { JoinLink } from "./join-link";
import styles from "./site-footer.module.css";

export function SiteFooter() {
  const email = contactEmail();
  return (
    <footer className={styles.footer}>
      <div className={styles.wrap}>
        <div className={styles.top}>
          <p className={styles.statement}>
            Built for the business
            <br />
            behind every business.
          </p>
          <nav aria-label="Footer" className={styles.groups}>
            <div>
              <h2>{footer.groups.product}</h2>
              <ul>
                {site.nav.map(({ id, label }) => (
                  <li key={id}>
                    <Link href={`/#${id}`}>{label}</Link>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h2>{footer.groups.support}</h2>
              <ul>
                <li>
                  <Link href="/#questions">Questions</Link>
                </li>
                <li>
                  <Link href="/sign-in">Sign in</Link>
                </li>
                {email ? (
                  <>
                    <li>
                      <JoinLink short />
                    </li>
                    <li>
                      <a href={`mailto:${email}`}>{email}</a>
                    </li>
                  </>
                ) : null}
              </ul>
            </div>
            <div>
              <h2>{footer.groups.legal}</h2>
              <ul>
                <li>
                  <Link href="/terms">Terms</Link>
                </li>
                <li>
                  <Link href="/privacy">Privacy</Link>
                </li>
              </ul>
            </div>
          </nav>
        </div>
        <div className={styles.bottom}>
          <p className={styles.copyright}>
            © <CopyrightYear /> DEALER
          </p>
          <p className={styles.sample}>{footer.sample}</p>
        </div>
        <div className={styles.name} aria-hidden="true">
          <Logo />
        </div>
      </div>
    </footer>
  );
}

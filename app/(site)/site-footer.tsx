import Link from "next/link";
import { contactEmail, contactWhatsApp } from "@/lib/site";
import { hactionPath } from "@/ui/brand-paths";
import { Logo } from "@/ui/logo";
import { footer, site } from "./content";
import { CopyrightYear } from "./copyright-year";
import { JoinLink } from "./join-link";
import styles from "./site-footer.module.css";
import { WhatsAppButton } from "./whatsapp-button";

export function SiteFooter() {
  const email = contactEmail();
  const hasWhatsApp = site.access === "pilot" && contactWhatsApp();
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
                {hasWhatsApp ? (
                  <li>
                    <WhatsAppButton short />
                  </li>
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
          <a href={site.parent.href} className={styles.parent}>
            <svg aria-hidden="true" viewBox="0 0 1562 467">
              <path fillRule="evenodd" d={hactionPath} />
            </svg>
            <span>
              {site.parent.label} <b>{site.parent.name}</b>
            </span>
          </a>
          <p className={styles.sample}>
            {footer.sample} {footer.photos.label}{" "}
            <a href={footer.photos.href}>{footer.photos.source}</a>,{" "}
            <a href={footer.photos.licenceHref}>{footer.photos.licence}</a>, {footer.photos.changes}
            .
          </p>
          <p className={styles.copyright}>
            © <CopyrightYear /> DEALER
          </p>
        </div>
        <div className={styles.name} aria-hidden="true">
          <Logo />
        </div>
      </div>
    </footer>
  );
}

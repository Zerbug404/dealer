import type { Metadata } from "next";
import { publicOrigin } from "@/lib/site";
import { displayFont } from "@/ui/display-font";
import styles from "./site.module.css";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

export const metadata: Metadata = { metadataBase: new URL(publicOrigin) };

/** Public pages: the website, terms and privacy. */
export default function SiteLayout({ children }: LayoutProps<"/">) {
  return (
    <div className={`${displayFont.variable} ${styles.page}`}>
      <a href="#content" className={styles.skip}>
        Skip to content
      </a>
      <SiteHeader />
      {children}
      <SiteFooter />
    </div>
  );
}

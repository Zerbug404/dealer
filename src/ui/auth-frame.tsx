import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./auth-frame.module.css";
import { displayFont } from "./display-font";
import { Logo } from "./logo";
import { LayeredSymbol } from "./symbol";

/** The screens where an account begins: sign in, enter a code, create a business, join a team. */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className={`${displayFont.variable} ${styles.frame}`}>
      <div className={styles.side}>
        <Link href="/" className={styles.home}>
          <Logo className="h-7" />
        </Link>
        <main className={styles.main}>{children}</main>
      </div>
      <div className={styles.panel} aria-hidden="true">
        <p>
          Built for the business
          <br />
          behind every business.
        </p>
        <LayeredSymbol layerClassNames={[styles.back, styles.middle, styles.front]} />
      </div>
    </div>
  );
}

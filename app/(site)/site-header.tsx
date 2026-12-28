"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Logo } from "@/ui/logo";
import { site } from "./content";
import { JoinLink } from "./join-link";
import styles from "./site.module.css";
import { WhatsAppButton } from "./whatsapp-button";

const more = [
  { id: "network", label: "Who it’s for" },
  { id: "questions", label: "Questions" },
];

export function SiteHeader() {
  const [scrolled, setScrolled] = useState(false);
  const [current, setCurrent] = useState<string>();
  const menu = useRef<HTMLDialogElement>(null);

  // The section under the middle of the screen is the current one in the navigation.
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      setScrolled(window.scrollY > 8);
      const line = window.innerHeight * 0.45;
      const passed = [
        ...document.querySelectorAll<HTMLElement>("main > section[id], main > div > section[id]"),
      ]
        .filter((section) => section.getBoundingClientRect().top < line)
        .at(-1);
      setCurrent(passed?.id);
    };
    const queue = () => {
      frame ||= requestAnimationFrame(read);
    };
    queue();
    window.addEventListener("scroll", queue, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", queue);
    };
  }, []);

  const close = () => menu.current?.close();
  return (
    <header className={styles.header} data-scrolled={scrolled || undefined}>
      <div className={`${styles.wrap} ${styles.bar}`}>
        <Link href="/" className={styles.home} data-site-logo>
          <Logo className={styles.logo} />
        </Link>
        <nav aria-label="Main" className={styles.nav}>
          {site.nav.map(({ id, label }) => (
            <Link key={id} href={`/#${id}`} aria-current={current === id ? "true" : undefined}>
              {label}
            </Link>
          ))}
        </nav>
        <div className={styles.actions}>
          <Link href="/sign-in" className={styles.signIn}>
            Sign in
          </Link>
          <JoinLink short className={`${styles.button} ${styles.small}`} />
          <button
            type="button"
            className={styles.menuButton}
            aria-haspopup="dialog"
            onClick={() => menu.current?.showModal()}
          >
            Menu
          </button>
        </div>
      </div>
      <dialog ref={menu} aria-label="Menu" className={`${styles.menu} ${styles.dark}`}>
        <div className={styles.wrap}>
          <div className={styles.menuTop}>
            <Logo className={styles.logo} />
            <button type="button" className={styles.menuButton} onClick={close}>
              Close
            </button>
          </div>
          <nav aria-label="Menu">
            {[...site.nav, ...more].map(({ id, label }) => (
              <Link key={id} href={`/#${id}`} onClick={close}>
                {label}
              </Link>
            ))}
          </nav>
          <div className={styles.menuLinks}>
            <JoinLink className={`${styles.button} ${styles.white}`} />
            <WhatsAppButton className={`${styles.button} ${styles.outline}`} onOpen={close} />
          </div>
          <Link href="/sign-in" className={styles.menuSignIn}>
            Sign in
          </Link>
        </div>
      </dialog>
    </header>
  );
}

"use client";

import { Check } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { LayeredSymbol } from "@/ui/symbol";
import { hero, sample, site } from "../content";
import { rupees } from "./samples";
import styles from "./deal.module.css";

const amount = `Rs ${rupees(sample.total)}`;

const news = [
  "",
  "The seller has a new order.",
  "Confirmed. The buyer sees it at once.",
  "The bill is saved for the buyer and the seller.",
];

const Done = ({ children }: { children: string }) => (
  <span className={styles.done}>
    <Check aria-hidden="true" />
    {children}
  </span>
);

/** One order, passed between the three layers of the DEALER symbol: buyer, seller, record. */
export function Deal() {
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  // The first step plays once by itself, after the opening if there is one. Then it waits.
  useEffect(() => {
    if (!site.motion.heroPlaysOnce || touched) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer = 0;
    const wait = (delay: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        // Never take the button away from someone who is on it.
        if (root.current?.contains(document.activeElement)) return;
        setStep((now) => (now === 0 ? 1 : now));
      }, delay);
    };
    const opening = document.querySelector<HTMLElement>('[data-opening="play"]');
    const ended = () => wait(1500);
    if (opening) window.addEventListener("dealer-opening-end", ended, { once: true });
    else wait(2200);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("dealer-opening-end", ended);
    };
  }, [touched]);

  const go = useCallback((next: number) => {
    setTouched(true);
    setStep(next);
  }, []);

  // The button moves to the other side, so the keyboard follows it.
  useEffect(() => {
    if (touched) root.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }, [step, touched]);

  const billed = step === 3;
  return (
    <div
      ref={root}
      className={styles.deal}
      data-step={step}
      role="group"
      aria-label="One order, seen by the buyer and the seller"
    >
      <div data-deal-symbol>
        <LayeredSymbol
          className={styles.symbol}
          layerClassNames={[styles.back, styles.middle, styles.front]}
        />
      </div>
      <div className={styles.record}>
        <small>{billed ? amount : "Both sides keep it"}</small>
        <strong key={String(billed)}>{billed ? sample.bill : "One record"}</strong>
      </div>
      <ol className={styles.track} aria-label="What the record holds">
        {hero.record.map((name, index) => (
          <li key={name} data-done={index < step || undefined}>
            <i>{index < step ? <Check aria-hidden="true" /> : null}</i>
            {name}
            {index < step ? <span className="sr-only">, done</span> : null}
          </li>
        ))}
      </ol>
      <div className={styles.seller}>
        <small>Seller</small>
        <strong>{sample.seller}</strong>
      </div>
      <div className={styles.sellerAction} key={`seller-${step}`}>
        {step === 1 ? (
          <button type="button" onClick={() => go(2)}>
            Confirm
          </button>
        ) : null}
        {step === 2 ? (
          <button type="button" onClick={() => go(3)}>
            Send bill
          </button>
        ) : null}
        {billed ? <Done>Bill sent</Done> : null}
      </div>
      <div className={styles.buyer}>
        <small>Buyer</small>
        <strong>{sample.buyer}</strong>
        <strong className={styles.total}>{amount}</strong>
        <div className={styles.buyerAction} key={`buyer-${step}`}>
          {step === 0 ? (
            <button type="button" onClick={() => go(1)}>
              Send order
            </button>
          ) : null}
          {step === 1 ? <Done>Order sent</Done> : null}
          {step === 2 ? <Done>Confirmed</Done> : null}
          {billed ? (
            <button type="button" className={styles.again} onClick={() => go(0)}>
              Start again
            </button>
          ) : null}
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {touched ? news[step] : ""}
      </p>
    </div>
  );
}

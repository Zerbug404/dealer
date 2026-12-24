"use client";

import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { manage, sample } from "../content";
import styles from "../site.module.css";

const papers = [
  { title: sample.order, by: `From ${sample.buyer}`, state: "Waiting for you", due: sample.total },
  {
    title: sample.order,
    by: `From ${sample.buyer}`,
    state: "Confirmed for the buyer",
    due: sample.total,
  },
  {
    title: sample.bill,
    by: `For ${sample.buyer}`,
    state: "Ready to print or save",
    due: sample.total,
  },
  { title: sample.bill, by: `For ${sample.buyer}`, state: "Paid in full", due: "Rs 0" },
] as const;

/** The same order from new to paid. Plays to the bill once, then the visitor chooses. */
export function OrderSteps() {
  const [step, setStep] = useState(0);
  const chosen = useRef(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = root.current;
    let timer = 0;
    const arrived = () => {
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      let next = 0;
      timer = window.setInterval(() => {
        next += 1;
        if (chosen.current || next > 2) return window.clearInterval(timer);
        setStep(next);
      }, 1500);
    };
    node?.addEventListener("arrived", arrived, { once: true });
    return () => {
      window.clearInterval(timer);
      node?.removeEventListener("arrived", arrived);
    };
  }, []);

  const paper = papers[step] ?? papers[0];
  return (
    <div className={styles.managing}>
      <ol className={styles.steps}>
        {manage.steps.map(({ name, text }, index) => (
          <li key={name}>
            <button
              type="button"
              aria-current={index === step ? "step" : undefined}
              onClick={() => {
                chosen.current = true;
                setStep(index);
              }}
            >
              <b>{name}</b>
              <span>
                <span>{text}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      <div ref={root} className={styles.paperStack} data-arrive>
        <div className={styles.document}>
          <h3>{paper.title}</h3>
          <small>{paper.by}</small>
          <dl>
            {sample.lines.map(({ quantity, name, amount }) => (
              <div key={name}>
                <dt>
                  {quantity} × {name}
                </dt>
                <dd>{amount}</dd>
              </div>
            ))}
            <div>
              <dt>Balance due</dt>
              <dd>{paper.due}</dd>
            </div>
          </dl>
          <p data-step={step} aria-live="polite">
            {step > 0 ? <Check aria-hidden="true" /> : null}
            {paper.state}
          </p>
        </div>
      </div>
    </div>
  );
}

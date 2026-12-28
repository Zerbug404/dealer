"use client";

import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { buy } from "../content";
import styles from "../site.module.css";
import { useGoods } from "./goods";
import { IndustryIcon } from "./industry-icon";
import { SamplePhoto } from "./sample-photo";
import { rupees } from "./samples";
import { useArrival } from "./use-arrival";

/** How a buyer gets a business price: ask, approved, order. Plays to the approval once. */
export function PriceRequest() {
  const [step, setStep] = useState(0);
  const { trade } = useGoods();
  const { root, choose } = useArrival<HTMLDivElement>(setStep, { steps: 1, every: 1600 });

  // The importer answers a moment later, however the request was made.
  useEffect(() => {
    if (step !== 1) return;
    const answer = window.setTimeout(() => setStep(2), 1600);
    return () => window.clearTimeout(answer);
  }, [step]);

  const product = trade.products[0];
  const approved = step >= 2;
  const state = buy.asking.states[step] ?? buy.asking.states[0];
  return (
    <div ref={root} className={styles.asking} data-arrive>
      <p className={styles.askingStore}>
        <i>
          <IndustryIcon industry="importers" />
        </i>
        {buy.asking.store}
      </p>
      <div className={styles.askingProduct}>
        <i>
          <SamplePhoto photo={product.photo} />
        </i>
        <div>
          <b>{product.name}</b>
          <small>{product.unit}</small>
          <p>
            <strong key={String(approved)}>
              Rs {rupees(approved ? product.trade : product.retail)}
            </strong>
            {approved ? (
              <s>
                <span className="sr-only">Retail </span>Rs {rupees(product.retail)}
              </s>
            ) : null}
          </p>
        </div>
      </div>
      <ol className={styles.askingSteps}>
        {buy.asking.steps.map((name, index) => (
          <li key={name} data-done={index < step || undefined}>
            <i>{index < step ? <Check aria-hidden="true" /> : null}</i>
            {name}
            {index < step ? <span className="sr-only">, done</span> : null}
          </li>
        ))}
      </ol>
      <div className={styles.askingEnd}>
        <p aria-live="polite">{state.note}</p>
        <button
          type="button"
          data-quiet={step === 1 || step === 3 || undefined}
          aria-disabled={step === 1 || undefined}
          onClick={() => {
            choose();
            if (step !== 1) setStep((step + 1) % 4);
          }}
        >
          {state.action}
        </button>
      </div>
    </div>
  );
}

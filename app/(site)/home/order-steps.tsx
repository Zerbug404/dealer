"use client";

import { Check } from "lucide-react";
import { useState } from "react";
import { manage, sample } from "../content";
import styles from "../site.module.css";
import { useGoods } from "./goods";
import { orderLines, rupees } from "./samples";
import { useArrival } from "./use-arrival";

const amount = `Rs ${rupees(sample.total)}`;
const papers = [
  { title: sample.order, by: "From your customer", state: "Waiting for you", due: amount },
  { title: sample.order, by: "From your customer", state: "Confirmed for the buyer", due: amount },
  { title: sample.bill, by: "For your customer", state: "Ready to print or save", due: amount },
  { title: sample.bill, by: "For your customer", state: "Paid in full", due: "Rs 0" },
] as const;

/** The same order from new to paid. Plays to the bill once, then the visitor chooses. */
export function OrderSteps() {
  const [step, setStep] = useState(0);
  const { trade } = useGoods();
  const { root, choose } = useArrival<HTMLDivElement>(setStep, { steps: 2, every: 1500 });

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
                choose();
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
            {orderLines(trade).map(({ product, quantity, amount: line }) => (
              <div key={product.name}>
                <dt>
                  {quantity} × {product.name}
                </dt>
                <dd>{rupees(line)}</dd>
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

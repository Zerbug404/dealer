"use client";

import { useState } from "react";
import { storeDomain } from "@/lib/site";
import { sample, sell, trades } from "../content";
import styles from "../site.module.css";
import { chooseGoods, useGoods } from "./goods";
import { IndustryIcon } from "./industry-icon";
import { SamplePhoto } from "./sample-photo";
import { rupees } from "./samples";
import { Segments } from "./segments";
import { useArrival } from "./use-arrival";

/** One store as everyone sees it, and as an approved buyer sees it. */
export function StoreWindow() {
  const [view, setView] = useState(0);
  const { index, trade } = useGoods();
  // Shows the difference once by itself, unless the visitor has already chosen.
  const { root, choose } = useArrival<HTMLDivElement>(setView, { steps: 1, every: 1400 });

  return (
    <div ref={root} className={styles.store} data-arrive data-approved={view === 1 || undefined}>
      <div className={styles.storeBar}>
        <div className={styles.storeName}>
          <i>
            <IndustryIcon industry="retailers" />
          </i>
          <div>
            {sample.store.name}
            <small>
              {storeDomain}/{sample.store.link}
            </small>
          </div>
        </div>
        <Segments
          label="Show prices as seen by"
          options={["Everyone", "Approved buyer"]}
          value={view}
          onChange={(next) => {
            choose();
            setView(next);
          }}
        />
      </div>
      <ul className={styles.products}>
        {trade.products.map((product) => (
          <li key={product.name}>
            <SamplePhoto photo={product.photo} />
            <div>
              <b>{product.name}</b>
              <small>{product.unit}</small>
              <p>
                <strong key={view}>Rs {rupees(view === 1 ? product.trade : product.retail)}</strong>
                {view === 1 ? (
                  <s>
                    <span className="sr-only">Retail </span>Rs {rupees(product.retail)}
                  </s>
                ) : null}
              </p>
            </div>
          </li>
        ))}
      </ul>
      <div className={styles.goods} role="group" aria-labelledby="goods-label">
        <span id="goods-label">{sell.goods}</span>
        {trades.map(({ id, name }, position) => (
          <button
            key={id}
            type="button"
            aria-pressed={position === index}
            onClick={() => chooseGoods(position)}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

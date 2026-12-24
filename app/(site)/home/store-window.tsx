"use client";

/* eslint-disable @next/next/no-img-element -- small, already optimised files in public/assets/website */
import { useEffect, useRef, useState } from "react";
import { storeDomain } from "@/lib/site";
import { sample, sell } from "../content";
import styles from "../site.module.css";
import { IndustryIcon } from "./industry-icon";
import { Segments } from "./segments";

/** One store as everyone sees it, and as an approved buyer sees it. */
export function StoreWindow() {
  const [view, setView] = useState(0);
  const chosen = useRef(false);
  const root = useRef<HTMLDivElement>(null);

  // Shows the difference once by itself, unless the visitor has already chosen.
  useEffect(() => {
    const node = root.current;
    let timer = 0;
    const arrived = () => {
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      timer = window.setTimeout(() => {
        if (!chosen.current) setView(1);
      }, 1400);
    };
    node?.addEventListener("arrived", arrived, { once: true });
    return () => {
      window.clearTimeout(timer);
      node?.removeEventListener("arrived", arrived);
    };
  }, []);

  return (
    <div ref={root} className={styles.store} data-arrive data-approved={view === 1 || undefined}>
      <div className={styles.storeBar}>
        <div className={styles.storeName}>
          <i>
            <IndustryIcon industry="distributors" />
          </i>
          <div>
            {sample.seller.name}
            <small>
              {storeDomain}/{sample.seller.link}
            </small>
          </div>
        </div>
        <Segments
          label="Show prices as seen by"
          options={["Everyone", "Approved buyer"]}
          value={view}
          onChange={(next) => {
            chosen.current = true;
            setView(next);
          }}
        />
      </div>
      <ul className={styles.products}>
        {sell.products.map((product) => (
          <li key={product.name}>
            <img src={`/assets/website/${product.image}.webp`} alt="" loading="lazy" />
            <div>
              <b>{product.name}</b>
              <small>{product.unit}</small>
              <p>
                <strong key={view}>Rs {view === 1 ? product.trade : product.retail}</strong>
                {view === 1 ? <s>Rs {product.retail}</s> : null}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

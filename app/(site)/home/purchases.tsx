"use client";

import { ChevronDown } from "lucide-react";
import { buy } from "../content";
import styles from "../site.module.css";
import { useGoods } from "./goods";
import { IndustryIcon } from "./industry-icon";
import { ProductArt } from "./product-art";
import { purchases, rupees, total } from "./samples";

/** The buyer's list: one order with each kind of supplier. */
export function Purchases() {
  const { trade } = useGoods();
  const orders = purchases(trade);
  return (
    <div className={styles.suppliers}>
      <h3>{buy.purchases}</h3>
      {buy.suppliers.map(({ kind, name, status, waiting }, index) => (
        <details key={kind} name="suppliers" open={index === 0}>
          <summary>
            <i>
              <IndustryIcon industry={kind} />
            </i>
            <div>
              <h4>{name}</h4>
              <p data-waiting-seller={waiting || undefined}>{status}</p>
            </div>
            <b>Rs {rupees(total(orders[index] ?? []))}</b>
            <ChevronDown aria-hidden="true" />
          </summary>
          <ul>
            {orders[index]?.map(({ product, quantity }) => (
              <li key={product.name}>
                <ProductArt art={product.art} />
                <span>
                  <b>
                    {quantity} × {product.name}
                  </b>
                  {product.unit}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}

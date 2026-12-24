/* eslint-disable @next/next/no-img-element -- small, already optimised files in public/assets/website */
import { ChevronDown, MessageCircle, ReceiptText, Tags } from "lucide-react";
import { buy } from "../content";
import styles from "../site.module.css";
import { Points, SectionHead } from "./section-head";

export function BuySection() {
  return (
    <section id="buy" tabIndex={-1} data-slab className={`${styles.slab} ${styles.mint}`}>
      <div className={styles.wrap}>
        <SectionHead title={buy.title} line={buy.line} />
        <div className={styles.buying}>
          <div className={styles.photo} data-arrive>
            <img
              src="/assets/website/delivery.webp"
              alt="Cartons stacked on a pallet, ready to receive"
              loading="lazy"
            />
          </div>
          <div className={styles.suppliers}>
            {buy.suppliers.map((supplier, index) => (
              <details key={supplier.name} name="suppliers" open={index === 0}>
                <summary>
                  <div>
                    <h3>{supplier.name}</h3>
                    <p data-waiting-seller={supplier.waiting || undefined}>{supplier.status}</p>
                  </div>
                  <b>Rs {supplier.total}</b>
                  <ChevronDown aria-hidden="true" />
                </summary>
                <ul>
                  {supplier.items.map((item) => (
                    <li key={item.name}>
                      <img src={`/assets/website/${item.image}.webp`} alt="" loading="lazy" />
                      <span>
                        <b>{item.name}</b>
                        {item.quantity}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        </div>
        <Points icons={[Tags, MessageCircle, ReceiptText]} points={buy.points} />
      </div>
    </section>
  );
}

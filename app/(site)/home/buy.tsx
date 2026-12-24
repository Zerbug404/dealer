import { MessageCircle, ReceiptText, Tags } from "lucide-react";
import { buy } from "../content";
import styles from "../site.module.css";
import { PriceRequest } from "./price-request";
import { Purchases } from "./purchases";
import { Points, SectionHead } from "./section-head";

export function BuySection() {
  return (
    <section id="buy" tabIndex={-1} data-slab className={`${styles.slab} ${styles.mint}`}>
      <div className={styles.wrap}>
        <SectionHead title={buy.title} line={buy.line} />
        <div className={styles.buying}>
          <PriceRequest />
          <Purchases />
        </div>
        <Points icons={[Tags, MessageCircle, ReceiptText]} points={buy.points} />
      </div>
    </section>
  );
}

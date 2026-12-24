import { FileSpreadsheet, Package, UserCheck } from "lucide-react";
import { sell } from "../content";
import styles from "../site.module.css";
import { Points, SectionHead } from "./section-head";
import { StoreWindow } from "./store-window";

export function SellSection() {
  return (
    <section id="sell" tabIndex={-1} data-slab className={`${styles.slab} ${styles.dark}`}>
      <div className={styles.wrap}>
        <SectionHead title={sell.title} line={sell.line} />
        <StoreWindow />
        <Points icons={[FileSpreadsheet, UserCheck, Package]} points={sell.points} />
      </div>
    </section>
  );
}

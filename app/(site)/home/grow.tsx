import { grow } from "../content";
import styles from "../site.module.css";
import { Report } from "./report";
import { SectionHead } from "./section-head";

export function GrowSection() {
  return (
    <section
      id="grow"
      tabIndex={-1}
      data-slab
      className={`${styles.slab} ${styles.dark} ${styles.greenGround}`}
    >
      <div className={styles.wrap}>
        <SectionHead title={grow.title} line={grow.line} />
        <Report />
      </div>
    </section>
  );
}

import { ShieldCheck, Truck, Users } from "lucide-react";
import { manage } from "../content";
import styles from "../site.module.css";
import { OrderSteps } from "./order-steps";
import { Points, SectionHead } from "./section-head";

export function ManageSection() {
  return (
    <section id="manage" tabIndex={-1} data-slab className={`${styles.slab} ${styles.paper}`}>
      <div className={styles.wrap}>
        <SectionHead title={manage.title} line={manage.line} />
        <OrderSteps />
        <Points icons={[Users, Truck, ShieldCheck]} points={manage.points} />
      </div>
    </section>
  );
}

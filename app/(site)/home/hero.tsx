import { hero, join, site } from "../content";
import { JoinLink } from "../join-link";
import styles from "../site.module.css";
import { Deal } from "./deal";

export function Hero() {
  return (
    <section className={styles.hero}>
      <div className={`${styles.wrap} ${styles.heroGrid}`}>
        <div className={styles.heroText}>
          <h1>
            {hero.title.map((line, index) => (
              <span key={line}>
                {line}
                {index < hero.title.length - 1 ? " " : ""}
              </span>
            ))}
          </h1>
          <p className={styles.statement}>
            {hero.statement.map((line, index) => (
              <span key={line}>
                {line}
                {index < hero.statement.length - 1 ? " " : ""}
              </span>
            ))}
          </p>
          <p className={styles.heroLine}>{hero.line}</p>
          <div className={styles.cta}>
            <JoinLink className={styles.button} />
            <span>{join[site.access].note}</span>
          </div>
        </div>
        <Deal />
      </div>
    </section>
  );
}

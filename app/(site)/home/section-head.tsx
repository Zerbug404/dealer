import type { LucideIcon } from "lucide-react";
import styles from "../site.module.css";

export function SectionHead({ title, line }: { title: string; line: string }) {
  return (
    <div className={styles.head} data-arrive>
      <h2>{title}</h2>
      <p>{line}</p>
    </div>
  );
}

export function Points({ icons, points }: { icons: LucideIcon[]; points: readonly string[] }) {
  return (
    <ul className={styles.points}>
      {points.map((point, index) => {
        const Icon = icons[index];
        return (
          <li key={point}>
            {Icon ? <Icon aria-hidden="true" /> : null}
            {point}
          </li>
        );
      })}
    </ul>
  );
}

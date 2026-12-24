import type { ReactNode } from "react";
import styles from "./industry-icon.module.css";

export type Industry =
  "importers" | "manufacturers" | "wholesalers" | "distributors" | "retailers" | "buyers";

const shapes: Record<Industry, ReactNode> = {
  importers: (
    <>
      <path d="M13 57V34H25V57Z" className={styles.forest} strokeWidth="5" strokeLinejoin="round" />
      <rect x="14.5" y="37" width="9" height="6" rx="1.5" className={styles.leaf} />
      <rect x="33" y="43" width="16" height="14" rx="3" className={styles.green} />
      <rect x="51" y="43" width="16" height="14" rx="3" className={styles.leaf} />
      <rect x="69" y="43" width="14" height="14" rx="3" className={styles.green} />
      <rect x="33" y="27" width="16" height="14" rx="3" className={styles.leaf} />
      <rect x="51" y="27" width="16" height="14" rx="3" className={styles.green} />
      <path
        d="M8 63H90C87 75 82 82 72 82H22C14 82 9 74 8 63Z"
        className={styles.forest}
        strokeWidth="5"
        strokeLinejoin="round"
      />
    </>
  ),
  manufacturers: (
    <>
      <rect x="65" y="14" width="14" height="42" rx="3" className={styles.leaf} />
      <path
        d="M12 82V48L33 34V48L54 34V48H84V82Z"
        className={styles.forest}
        strokeWidth="6"
        strokeLinejoin="round"
      />
      <rect x="22" y="59" width="12" height="12" rx="2.5" className={styles.leaf} />
      <rect x="42" y="59" width="12" height="12" rx="2.5" className={styles.leaf} />
      <rect x="62" y="59" width="12" height="12" rx="2.5" className={styles.leaf} />
    </>
  ),
  wholesalers: (
    <>
      <path
        d="M11 82V39L48 17L85 39V82Z"
        className={styles.forest}
        strokeWidth="6"
        strokeLinejoin="round"
      />
      <path d="M23 85V50a5 5 0 0 1 5-5H68a5 5 0 0 1 5 5V85Z" className={styles.white} />
      <rect x="27" y="67" width="20" height="18" rx="3" className={styles.green} />
      <rect x="49" y="67" width="20" height="18" rx="3" className={styles.leaf} />
      <rect x="38" y="47.5" width="20" height="17.5" rx="3" className={styles.green} />
    </>
  ),
  distributors: (
    <>
      <rect x="5" y="27" width="53" height="46" rx="5" className={styles.green} />
      <path
        d="M65 43H78L89 57V70H65Z"
        className={styles.forest}
        strokeWidth="6"
        strokeLinejoin="round"
      />
      <path
        d="M69 47H76.500L83 55.500H69Z"
        className={styles.leaf}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle cx="24" cy="74" r="12" className={styles.white} />
      <circle cx="24" cy="74" r="9" className={styles.forest} />
      <circle cx="74" cy="74" r="12" className={styles.white} />
      <circle cx="74" cy="74" r="9" className={styles.forest} />
    </>
  ),
  retailers: (
    <>
      <rect x="14" y="40" width="68" height="45" rx="4" className={styles.forest} />
      <rect x="23" y="55" width="25" height="19" rx="3" className={styles.leaf} />
      <rect x="56" y="55" width="17" height="30" rx="3" className={styles.white} />
      <path d="M8 17H24V41a8 8 0 0 1-16 0Z" className={styles.green} />
      <path d="M24 17H40V41a8 8 0 0 1-16 0Z" className={styles.leaf} />
      <path d="M40 17H56V41a8 8 0 0 1-16 0Z" className={styles.green} />
      <path d="M56 17H72V41a8 8 0 0 1-16 0Z" className={styles.leaf} />
      <path d="M72 17H88V41a8 8 0 0 1-16 0Z" className={styles.green} />
    </>
  ),
  buyers: (
    <>
      <path
        d="M35 33V24a6 6 0 0 1 6-6H55a6 6 0 0 1 6 6V33"
        className={styles.handle}
        strokeWidth="6"
      />
      <rect x="10" y="33" width="76" height="50" rx="7" className={styles.forest} />
      <path d="M10 40a7 7 0 0 1 7-7H79a7 7 0 0 1 7 7V54L48 62 10 54Z" className={styles.green} />
      <rect x="40" y="52" width="16" height="15" rx="4" className={styles.leaf} />
    </>
  ),
};

/** DEALER's own two-colour icons for the kinds of business it serves. */
export function IndustryIcon({ industry }: { industry: Industry }) {
  return (
    <svg viewBox="0 0 96 96" aria-hidden="true" className={styles.icon}>
      {shapes[industry]}
    </svg>
  );
}

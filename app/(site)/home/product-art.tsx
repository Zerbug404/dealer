import type { ReactNode } from "react";
import styles from "./industry-icon.module.css";

export type Art =
  | "rice"
  | "tea"
  | "oil"
  | "biscuits"
  | "paint"
  | "cement"
  | "tiles"
  | "bulbs"
  | "shirts"
  | "trousers"
  | "shoes"
  | "bags"
  | "headphones"
  | "chargers"
  | "speakers"
  | "keyboards";

const { forest, green, leaf, white, layer, handle } = styles;

const shapes: Record<Art, ReactNode> = {
  rice: (
    <>
      <path d="M24 22C20 40 17 62 20 86H76C79 62 76 40 72 22Z" className={leaf} />
      <path d="M22 10H74L70 24H26Z" className={green} />
      <rect x="22" y="21" width="52" height="6" rx="3" className={forest} />
      <path
        d="M34 42H62a5 5 0 0 1 5 5V66a5 5 0 0 1-5 5H34a5 5 0 0 1-5-5V47a5 5 0 0 1 5-5Z"
        className={white}
      />
      <path d="M48 47C56 53 56 60 48 66C40 60 40 53 48 47Z" className={forest} />
    </>
  ),
  tea: (
    <>
      <path d="M27 24H69V86H27Z" className={green} />
      <path d="M31 10H65L69 25H27Z" className={forest} />
      <rect x="27" y="40" width="42" height="29" className={white} />
      <path d="M38 63C36 50 45 45 59 45C60 58 52 66 38 63Z" className={leaf} />
      <path d="M36 66L50 53" className={handle} strokeWidth="3" />
    </>
  ),
  oil: (
    <>
      <rect x="40" y="8" width="16" height="11" rx="3" className={forest} />
      <path
        d="M42 18H54V28C54 34 66 36 66 46V82a6 6 0 0 1-6 6H36a6 6 0 0 1-6-6V46C30 36 42 34 42 28Z"
        className={leaf}
      />
      <rect x="30" y="50" width="36" height="25" className={white} />
      <path d="M48 53C53 60 55 63 55 66a7 7 0 0 1-14 0C41 63 43 60 48 53Z" className={green} />
    </>
  ),
  biscuits: (
    <>
      <rect x="12" y="30" width="72" height="38" rx="7" className={green} />
      <path d="M12 34L6 30V68L12 64ZM84 34L90 30V68L84 64Z" className={forest} />
      <circle cx="40" cy="49" r="13" className={white} />
      <circle cx="58" cy="49" r="13" className={leaf} />
      <circle cx="54" cy="45" r="2" className={forest} />
      <circle cx="62" cy="47" r="2" className={forest} />
      <circle cx="57" cy="54" r="2" className={forest} />
    </>
  ),
  paint: (
    <>
      <path d="M20 36C20 2 76 2 76 36" className={handle} strokeWidth="4" />
      <path d="M18 34H78L74 82a6 6 0 0 1-6 6H28a6 6 0 0 1-6-6Z" className={leaf} />
      <rect x="14" y="29" width="68" height="11" rx="4" className={forest} />
      <path
        d="M30 40H60V57a5 5 0 0 1-10 0V54a5 5 0 0 0-10 0V66a5 5 0 0 1-10 0Z"
        className={green}
      />
    </>
  ),
  cement: (
    <>
      <path d="M12 60C10 68 10 78 13 86H83C86 78 86 68 84 60Z" className={green} />
      <path d="M16 34C14 42 14 50 16 58H80C82 50 82 42 80 34Z" className={leaf} />
      <path d="M20 10C18 17 18 25 20 32H76C78 25 78 17 76 10Z" className={forest} />
      <rect x="36" y="40" width="24" height="12" rx="3" className={white} />
      <rect x="36" y="66" width="24" height="12" rx="3" className={white} />
      <rect x="36" y="15" width="24" height="12" rx="3" className={white} />
    </>
  ),
  tiles: (
    <>
      <rect x="12" y="12" width="34" height="34" rx="4" className={green} />
      <rect x="50" y="12" width="34" height="34" rx="4" className={leaf} />
      <rect x="12" y="50" width="34" height="34" rx="4" className={leaf} />
      <rect x="50" y="50" width="34" height="34" rx="4" className={forest} />
      <path d="M29 20L38 29L29 38L20 29ZM67 58L76 67L67 76L58 67Z" className={white} />
    </>
  ),
  bulbs: (
    <>
      <path
        d="M48 8a27 27 0 0 1 15 49.500C60 60 60 63 60 67H36C36 63 36 60 33 57.500A27 27 0 0 1 48 8Z"
        className={leaf}
      />
      <path d="M40 38L48 46L56 38M48 46V66" className={handle} strokeWidth="4" />
      <rect x="35" y="67" width="26" height="8" rx="3" className={forest} />
      <path d="M38 77H58L54 87a4 4 0 0 1-4 2H46a4 4 0 0 1-4-2Z" className={green} />
    </>
  ),
  shirts: (
    <>
      <path d="M34 12C38 21 58 21 62 12L88 25L80 45L70 41V86H26V41L16 45L8 25Z" className={green} />
      <path d="M34 12C38 21 58 21 62 12L67 14.500C61 29 35 29 29 14.500Z" className={forest} />
      <rect x="52" y="37" width="11" height="12" rx="2.500" className={leaf} />
    </>
  ),
  trousers: (
    <>
      <path d="M26 20H70L78 87H55L48 46L41 87H18Z" className={green} />
      <path d="M27 10H69L70.500 23H25.500Z" className={forest} />
      <path d="M25.500 24H38C38 32 33 36 24 36ZM70.500 24H58C58 32 63 36 72 36Z" className={leaf} />
    </>
  ),
  shoes: (
    <>
      <path d="M10 34H34C40 46 50 52 66 54C80 56 88 60 88 70H10Z" className={green} />
      <path d="M66 54C80 56 88 60 88 70H68C62 66 62 59 66 54Z" className={leaf} />
      <rect x="8" y="68" width="82" height="11" rx="5" className={forest} />
      <path
        d="M36 47L44 41M43 52L51 46M51 56L58 50"
        className={styles.lace}
        strokeWidth="4"
        strokeLinecap="round"
      />
    </>
  ),
  bags: (
    <>
      <path d="M36 20V16a7 7 0 0 1 7-7H53a7 7 0 0 1 7 7V20" className={handle} strokeWidth="5" />
      <path
        d="M20 42C20 26 30 17 48 17S76 26 76 42V80a8 8 0 0 1-8 8H28a8 8 0 0 1-8-8Z"
        className={green}
      />
      <rect x="28" y="52" width="40" height="27" rx="5" className={leaf} />
      <rect x="28" y="59" width="40" height="5" className={forest} />
      <rect x="34" y="31" width="28" height="7" rx="3.500" className={forest} />
    </>
  ),
  headphones: (
    <>
      <path d="M18 58V46a30 30 0 0 1 60 0V58" className={handle} strokeWidth="8" />
      <rect x="10" y="50" width="22" height="34" rx="8" className={green} />
      <rect x="64" y="50" width="22" height="34" rx="8" className={green} />
      <rect x="27" y="54" width="9" height="26" rx="4" className={leaf} />
      <rect x="60" y="54" width="9" height="26" rx="4" className={leaf} />
    </>
  ),
  chargers: (
    <>
      <path d="M48 66V74a10 10 0 0 0 20 0V56" className={handle} strokeWidth="5" />
      <rect x="62" y="38" width="12" height="20" rx="3" className={leaf} />
      <rect x="35" y="8" width="6" height="16" rx="2" className={forest} />
      <rect
        x="55"
        y="8"
        width="6"
        height="16"
        rx="2"
        className={forest}
        transform="translate(-6)"
      />
      <rect x="24" y="21" width="36" height="46" rx="8" className={green} />
      <path d="M44 29L34 46H41L38 59L50 41H43Z" className={white} />
    </>
  ),
  speakers: (
    <>
      <rect x="24" y="8" width="48" height="80" rx="9" className={forest} />
      <circle cx="48" cy="28" r="10" className={leaf} />
      <circle cx="48" cy="60" r="18" className={green} />
      <circle cx="48" cy="60" r="8" className={leaf} />
    </>
  ),
  keyboards: (
    <>
      <rect x="6" y="28" width="84" height="44" rx="7" className={forest} />
      <path
        d="M14 36H23V45H14ZM27 36H36V45H27ZM40 36H49V45H40ZM53 36H62V45H53ZM66 36H82V45H66ZM14 55H23V64H14ZM73 55H82V64H73Z"
        className={leaf}
      />
      <rect x="27" y="55" width="42" height="9" className={layer} />
    </>
  ),
};

/** DEALER's own drawings of everyday goods, in the same two greens as the business icons. */
export function ProductArt({ art }: { art: Art }) {
  return (
    <svg viewBox="0 0 96 96" aria-hidden="true" className={styles.icon}>
      {shapes[art]}
    </svg>
  );
}

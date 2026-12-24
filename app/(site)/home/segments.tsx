import styles from "../site.module.css";

/** A small switch between two views of the same thing. */
export function Segments({
  label,
  options,
  value,
  onChange,
  onGreen,
}: {
  label: string;
  options: readonly string[];
  value: number;
  onChange: (value: number) => void;
  onGreen?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className={styles.segments} data-on-green={onGreen}>
      {options.map((option, index) => (
        <button
          key={option}
          type="button"
          aria-pressed={index === value}
          onClick={() => onChange(index)}
        >
          {option}
        </button>
      ))}
    </div>
  );
}

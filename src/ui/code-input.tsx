"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import styles from "./code-input.module.css";
import { codeLength, tidyCode } from "./code-digits";

type CodeInputProps = Omit<ComponentProps<"input">, "ref" | "value" | "defaultValue" | "className">;

type Shown = { code: string; start: number; end: number };

function read(field: HTMLInputElement): Shown {
  return { code: field.value, start: field.selectionStart ?? 0, end: field.selectionEnd ?? 0 };
}

/** Leaves only the code in the field, and tells what it now holds. */
function tidy(field: HTMLInputElement): Shown {
  const { code, caret } = tidyCode(field.value, field.selectionStart ?? field.value.length);
  if (code !== field.value) {
    field.value = code;
    field.setSelectionRange(caret, caret);
  }
  return read(field);
}

/**
 * A 6-digit code, one box per digit. It is a single input behind drawn boxes, so pasting,
 * filling in from a password app, the keyboard and screen readers work as in any other field.
 */
export function CodeInput(props: CodeInputProps) {
  const input = useRef<HTMLInputElement>(null);
  const [{ code, start, end }, setShown] = useState<Shown>({ code: "", start: 0, end: 0 });

  useEffect(() => {
    const field = input.current;
    if (!field) return;
    // Something may have been typed before the page's scripts were ready.
    if (field.value) setShown(tidy(field));
    // React's onSelect misses a selection made by code, such as the one after a wrong code.
    const follow = () => {
      if (document.activeElement === field) setShown(read(field));
    };
    field.addEventListener("select", follow);
    document.addEventListener("selectionchange", follow);
    return () => {
      field.removeEventListener("select", follow);
      document.removeEventListener("selectionchange", follow);
    };
  }, []);

  // With nothing selected, the box the next digit goes in; the last one once the code is full.
  const first = Math.min(start, codeLength - 1);
  const last = Math.max(first, end - 1);

  return (
    <div className={styles.code}>
      <input
        inputMode="numeric"
        autoComplete="one-time-code"
        {...props}
        ref={input}
        className={styles.input}
        // onInput, not onChange: React skips onChange when a password app sets the value itself.
        onInput={(event) => setShown(tidy(event.currentTarget))}
      />
      <div className={styles.boxes} aria-hidden="true">
        {Array.from({ length: codeLength }, (_, index) => (
          <span
            key={index}
            className={styles.box}
            data-current={(index >= first && index <= last) || undefined}
          >
            {code[index] ?? <span className={styles.caret} />}
          </span>
        ))}
      </div>
    </div>
  );
}

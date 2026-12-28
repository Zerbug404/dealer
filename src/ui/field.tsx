import { cloneElement, type ReactElement } from "react";
import { cn } from "@/lib/cn";

type ControlProps = {
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
};

type FieldProps = {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  className?: string;
  /** For a label that a table heading replaces on wider screens. */
  labelClassName?: string;
  /** Something to weigh before saving, shown above the hint or error. */
  note?: string;
  /** Announce changes to the hint or error as they happen (for checks while typing). */
  live?: boolean;
  /** One Input, Textarea or Select. Field gives it the id and links the hint or error. */
  children: ReactElement<ControlProps>;
};

/** Label, hint and error message around one input. */
export function Field({
  id,
  label,
  hint,
  error,
  className,
  labelClassName,
  note,
  live,
  children,
}: FieldProps) {
  const messageId = live
    ? `${id}-message`
    : error
      ? `${id}-error`
      : hint
        ? `${id}-hint`
        : undefined;
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <label htmlFor={id} className={cn("text-body font-medium text-text", labelClassName)}>
        {label}
      </label>
      {cloneElement(children, {
        id,
        "aria-describedby": note ? cn(`${id}-note`, messageId) : messageId,
        "aria-invalid": error ? true : undefined,
      })}
      {note ? (
        <p
          id={`${id}-note`}
          className="text-small font-medium wrap-anywhere text-warning tabular-nums"
        >
          {note}
        </p>
      ) : null}
      {live ? (
        <p
          id={messageId}
          aria-live="polite"
          className={cn("text-small", error ? "text-danger" : "text-text-secondary")}
        >
          {error ?? hint}
        </p>
      ) : error ? (
        <p id={messageId} className="text-small text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-small text-text-secondary">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Shared input styling. Phones use 16 px text so iOS does not zoom. */
export const controlClasses =
  "w-full rounded-sm border border-border-strong bg-surface px-3 text-body-lg text-text transition-colors placeholder:text-text-secondary disabled:cursor-not-allowed disabled:bg-bg disabled:text-text-secondary aria-invalid:border-danger sm:text-body";

import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

type CheckboxProps = Omit<ComponentProps<"input">, "type" | "id"> & {
  id: string;
  label: string;
  description?: string;
};

/** Checkbox with its label; the whole row is the touch target. */
export function Checkbox({ id, label, description, className, ...props }: CheckboxProps) {
  return (
    <label
      htmlFor={id}
      className={cn("flex min-h-touch cursor-pointer items-start gap-3 py-3", className)}
    >
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 size-5 shrink-0 cursor-pointer accent-brand-600"
        aria-describedby={description ? `${id}-description` : undefined}
        {...props}
      />
      <span className="flex flex-col">
        <span className="text-body text-text">{label}</span>
        {description ? (
          <span id={`${id}-description`} className="text-small text-text-secondary">
            {description}
          </span>
        ) : null}
      </span>
    </label>
  );
}

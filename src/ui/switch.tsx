"use client";

import { useId } from "react";
import { cn } from "@/lib/cn";

type SwitchProps = {
  label: string;
  description?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  /** The change is being saved. */
  busy?: boolean;
  className?: string;
};

/** An on/off control that applies immediately. Use Checkbox inside forms that are submitted. */
export function Switch({
  label,
  description,
  checked,
  onCheckedChange,
  disabled,
  busy,
  className,
}: SwitchProps) {
  const id = useId();
  return (
    <div
      className={cn(
        "flex min-h-touch gap-3",
        description ? "items-start py-3" : "items-center",
        className,
      )}
    >
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-busy={busy || undefined}
        aria-describedby={description ? `${id}-description` : undefined}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className={cn(
          "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50",
          checked ? "bg-brand-600" : "bg-text-secondary",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "inline-block size-5 rounded-full bg-surface transition-transform",
            checked ? "translate-x-5.5" : "translate-x-0.5",
          )}
        />
      </button>
      <span className="flex flex-col">
        <label htmlFor={id} className="cursor-pointer text-body text-text">
          {label}
        </label>
        {description ? (
          <span id={`${id}-description`} className="text-small text-text-secondary">
            {description}
          </span>
        ) : null}
      </span>
    </div>
  );
}

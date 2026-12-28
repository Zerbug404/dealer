"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { splitValues } from "@/modules/catalog/combinations";
import { controlClasses } from "@/ui/field";

export const maxValueLength = 50;

type Props = {
  /** The option's name, for screen readers. */
  option: string;
  values: string[];
  /** Returns the values that could not be added, to keep in the box. */
  onAdd: (values: string[]) => string[];
  onRename: (from: string, to: string) => void;
  onRemove: (value: string) => void;
  // Given by Field, for the box that adds a value.
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
};

/** An option's values, each typed once. Every value can be corrected in place. */
export function OptionValues({ option, values, onAdd, onRename, onRemove, ...box }: Props) {
  const [text, setText] = useState("");
  function add() {
    put(splitValues(text));
  }
  function put(added: string[]) {
    setText(added.length > 0 ? onAdd(added).join(", ") : "");
  }
  return (
    <div className="flex flex-wrap gap-2">
      {values.map((value, index) => (
        <Value
          // By place, so correcting a value keeps the keyboard in it.
          key={index}
          option={option}
          value={value}
          onRename={(to) => onRename(value, to)}
          onRemove={() => onRemove(value)}
        />
      ))}
      <input
        {...box}
        data-uncommitted={text.trim() ? "" : undefined}
        className={cn(controlClasses, "h-touch min-w-32 flex-1 basis-32 sm:h-10")}
        placeholder="Add a value"
        autoComplete="off"
        value={text}
        onChange={(event) => setText(event.target.value)}
        // A typed value counts without Enter too, so none is lost by saving.
        onBlur={add}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          add();
        }}
        onPaste={(event) => {
          // One line per value, as copied from a sheet; a text box would join them.
          const pasted = event.clipboardData.getData("text");
          if (splitValues(pasted).length < 2) return;
          event.preventDefault();
          put(splitValues(`${text},${pasted}`));
        }}
      />
    </div>
  );
}

function Value({
  option,
  value,
  onRename,
  onRemove,
}: {
  option: string;
  value: string;
  onRename: (to: string) => void;
  onRemove: () => void;
}) {
  // What is typed, until the person leaves the box.
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? value;
  function rename() {
    const next = text.trim();
    // The caller refuses a value that is there already; then this one shows again.
    setTyped(null);
    if (next && next !== value) onRename(next);
  }
  return (
    <span className="flex h-touch max-w-full items-center rounded-sm border border-border-strong bg-bg focus-within:border-brand-600 sm:h-10">
      <input
        aria-label={`${option}: ${value}`}
        data-uncommitted={text === value ? undefined : ""}
        size={Math.max(text.length, 2)}
        maxLength={maxValueLength}
        className="h-full min-w-0 rounded-sm bg-transparent pl-3 text-body-lg text-text sm:text-body"
        value={text}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={rename}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          rename();
        }}
      />
      <button
        type="button"
        aria-label={`Remove ${value}`}
        onClick={onRemove}
        className="flex h-full w-touch shrink-0 items-center justify-center rounded-sm text-text-secondary hover:text-text sm:w-10"
      >
        <X aria-hidden className="size-4" strokeWidth={1.5} />
      </button>
    </span>
  );
}

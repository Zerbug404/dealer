"use client";

import { useState } from "react";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";
import { SaveForm } from "@/ui/save-form";

/** Type to see the save bar; saving an empty name is refused. */
export function SaveFormDemo() {
  const [saved, setSaved] = useState("Acme");
  const [first, setFirst] = useState(true);
  const [name, setName] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  return (
    <SaveForm
      label="Example settings"
      saveLabel="Save example"
      unsaved={name !== saved}
      first={first}
      pending={false}
      error={error}
      onSave={() => {
        if (!name.trim()) return setError("Enter a name.");
        setError(null);
        setSaved(name);
        setFirst(false);
      }}
      onUndo={() => {
        setName(saved);
        setError(null);
      }}
      className="max-w-3xl"
    >
      <Field id="save-form-demo" label="Name">
        <Input value={name} onChange={(event) => setName(event.target.value)} />
      </Field>
    </SaveForm>
  );
}

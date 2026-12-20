"use client";

import { useState } from "react";
import { Switch } from "@/ui/switch";

export function SwitchDemo() {
  const [on, setOn] = useState(true);
  return (
    <div className="flex flex-col gap-3">
      <Switch label="Show stock on storefront" checked={on} onCheckedChange={setOn} />
      <Switch label="Disabled" checked={false} onCheckedChange={() => {}} disabled />
    </div>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/ui/button";

/** The page opens in a new tab. A tab the browser will not close goes to the demos instead. */
export function CloseTab() {
  const router = useRouter();
  return (
    <Button
      variant="secondary"
      className="min-h-touch self-start"
      onClick={() => {
        window.close();
        router.push("/demo");
      }}
    >
      Back to the demo
    </Button>
  );
}

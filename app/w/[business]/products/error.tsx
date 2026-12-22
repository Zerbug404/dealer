"use client";

import { Button } from "@/ui/button";
import { Card, CardBody } from "@/ui/card";
import { useCrashReport } from "@/ui/use-crash-report";

/** Shown inside the workspace when the products page fails to load. */
export default function ProductsError({ error, retry }: { error: Error; retry: () => void }) {
  useCrashReport(error);
  return (
    <Card className="max-w-md">
      <CardBody className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-title-sm font-semibold text-text">Products did not load</h1>
          <p className="text-body text-text-secondary">Check your connection and try again.</p>
        </div>
        <Button variant="secondary" onClick={retry} className="self-start">
          Try again
        </Button>
      </CardBody>
    </Card>
  );
}

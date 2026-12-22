"use client";

import { Button } from "@/ui/button";
import { Card, CardBody } from "@/ui/card";
import { useCrashReport } from "@/ui/use-crash-report";

/** Shown when the workspace or a page in it fails to load. */
export default function WorkspaceError({ error, retry }: { error: Error; retry: () => void }) {
  useCrashReport(error);
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <Card className="w-full max-w-sm">
        <CardBody className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="text-title-sm font-semibold text-text">This workspace did not load</h1>
            <p className="text-body text-text-secondary">Check your connection and try again.</p>
          </div>
          <Button variant="secondary" onClick={retry}>
            Try again
          </Button>
        </CardBody>
      </Card>
    </main>
  );
}

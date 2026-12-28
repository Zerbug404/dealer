import { PageColumn, PageSkeleton } from "@/ui/page";
import { Skeleton } from "@/ui/skeleton";

/** Loading state of the settings tabs. */
export function SettingsSkeleton() {
  return (
    <PageSkeleton label="Loading settings" tabs>
      <PageColumn>
        <Skeleton className="h-80 w-full rounded-lg" />
      </PageColumn>
    </PageSkeleton>
  );
}

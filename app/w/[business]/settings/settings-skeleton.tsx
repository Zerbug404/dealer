import { Skeleton } from "@/ui/skeleton";

/** Loading state of the settings tabs. */
export function SettingsSkeleton() {
  return (
    <div
      className="flex flex-col gap-6"
      role="status"
      aria-busy="true"
      aria-label="Loading settings"
    >
      <Skeleton className="h-9 w-40" />
      <Skeleton className="h-touch w-80 max-w-full rounded-md" />
      <Skeleton className="h-80 w-full max-w-3xl rounded-lg" />
    </div>
  );
}

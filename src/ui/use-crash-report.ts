"use client";

import { useEffect } from "react";
import { reportCrash } from "@/lib/report-crash";

/** For error pages: sends one alert for the error they show. */
export function useCrashReport(error: Error): void {
  useEffect(() => {
    void reportCrash(error);
  }, [error]);
}

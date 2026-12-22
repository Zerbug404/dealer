"use client";

import { Geist } from "next/font/google";
import "./globals.css";
import { Button } from "@/ui/button";
import { StatusPage } from "@/ui/status-page";
import { useCrashReport } from "@/ui/use-crash-report";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

/** Last resort when the root layout itself fails; it replaces the whole page. */
export default function GlobalError({ error, retry }: { error: Error; retry: () => void }) {
  useCrashReport(error);
  return (
    <html lang="en" className={`${geistSans.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-bg font-sans text-text">
        <StatusPage title="Something went wrong" description="DEALER did not load. Try again.">
          <Button onClick={retry}>Try again</Button>
        </StatusPage>
      </body>
    </html>
  );
}

"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { storePath } from "@/lib/store-path";

const productPath = /^\/s\/[^/]+\/products\/([0-9a-f-]{36})$/i;

/** Tells the store a page was shown (visit and product view counts). Sends nothing personal. */
export function StoreBeacon({ slug }: { slug: string }) {
  const pathname = usePathname();
  // One beacon per page shown, even when React runs the effect twice in development.
  const sent = useRef<string | null>(null);
  useEffect(() => {
    if (typeof navigator.sendBeacon !== "function" || sent.current === pathname) return;
    sent.current = pathname;
    const productId = productPath.exec(pathname)?.[1];
    const body = new Blob([JSON.stringify(productId ? { productId } : {})], {
      type: "application/json",
    });
    navigator.sendBeacon(storePath(slug, "/events"), body);
  }, [slug, pathname]);
  return null;
}

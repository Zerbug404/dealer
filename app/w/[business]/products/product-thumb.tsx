"use client";

import { Package } from "lucide-react";
import { useState } from "react";
import { ProductPhoto } from "@/ui/product-photo";

/**
 * A product's first photo in the list, or an icon when it has none or the photo does not
 * load. A fixed size keeps it to two small resized copies, made only once it is scrolled to.
 */
export function ProductThumb({ path }: { path: string | null }) {
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-muted text-text-secondary">
      {path && failed !== path ? (
        <ProductPhoto
          path={path}
          alt=""
          width={48}
          height={48}
          className="size-full object-cover"
          onError={() => setFailed(path)}
        />
      ) : (
        <Package aria-hidden className="size-5" strokeWidth={1.5} />
      )}
    </div>
  );
}

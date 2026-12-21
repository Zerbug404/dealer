"use client";

import { Package } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/cn";

type Props = { name: string; urls: string[] };

/** The product's photos: one large image and, when there are several, thumbnails to switch. */
export function ProductGallery({ name, urls }: Props) {
  const [current, setCurrent] = useState(0);
  const shown = urls[current] ?? urls[0];
  return (
    <div className="flex flex-col gap-3">
      <div className="relative aspect-square overflow-hidden rounded-lg border border-border bg-surface">
        {shown ? (
          <Image
            src={shown}
            alt={urls.length > 1 ? `${name}, photo ${current + 1} of ${urls.length}` : name}
            fill
            priority
            sizes="(min-width: 1024px) 40vw, 100vw"
            className="object-contain"
          />
        ) : (
          <div className="flex size-full items-center justify-center bg-muted text-text-secondary">
            <Package aria-hidden className="size-16" strokeWidth={1.5} />
          </div>
        )}
      </div>
      {urls.length > 1 ? (
        <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Photos">
          {urls.map((url, index) => (
            <li key={url} className="shrink-0">
              <button
                type="button"
                aria-label={`Show photo ${index + 1}`}
                aria-pressed={index === current}
                onClick={() => setCurrent(index)}
                className={cn(
                  "relative block size-16 overflow-hidden rounded-md border-2 bg-surface",
                  index === current ? "border-accent" : "border-border hover:border-border-strong",
                )}
              >
                <Image src={url} alt="" fill sizes="64px" className="object-cover" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

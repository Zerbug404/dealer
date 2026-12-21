"use client";

import { ImagePlus, LoaderCircle } from "lucide-react";
import Image from "next/image";
import { useId, useRef, useState, useTransition } from "react";
import { productImageUrl } from "@/lib/storage";
import {
  removeProductImageAction,
  setProductCoverAction,
  uploadProductImageAction,
} from "@/modules/catalog/image-actions";
import { maxImagesPerProduct } from "@/modules/catalog/rules";
import { Badge } from "@/ui/badge";
import { buttonClasses } from "@/ui/button";
import { cn } from "@/lib/cn";

const acceptedTypes = ["image/png", "image/jpeg", "image/webp"];
// A chosen photo may be up to 20 MB: the browser shrinks it to at most 1,600 px
// before upload, so what reaches the server stays under its 2 MB limit.
const maxChosenBytes = 20 * 1024 * 1024;
const maxSide = 1600;

/** Scales the photo so its longest side is at most 1,600 px and encodes it as WebP, or JPEG where WebP is unsupported. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const encode = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
  const webp = await encode("image/webp");
  if (webp?.type === "image/webp") return webp;
  const jpeg = await encode("image/jpeg");
  if (!jpeg) throw new Error("The image could not be encoded");
  return jpeg;
}

const linkButton =
  "min-h-touch text-small font-medium hover:underline disabled:opacity-50 sm:min-h-6";

type Props = { slug: string; productId: string; productName: string; initial: string[] };

/** Photos of a saved product: add, make cover, remove. Each change is saved at once. */
export function ProductImages({ slug, productId, productName, initial }: Props) {
  const [images, setImages] = useState(initial);
  const [message, setMessage] = useState<{ kind: "error" | "status"; text: string } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [pending, startTransition] = useTransition();
  // Removing deletes the file, so it takes a second, confirming click.
  const [confirming, setConfirming] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const room = maxImagesPerProduct - images.length;

  function onFiles(list: FileList | null) {
    const files = [...(list ?? [])];
    if (input.current) input.current.value = "";
    if (files.length === 0) return;
    if (files.some((file) => !acceptedTypes.includes(file.type))) {
      setMessage({ kind: "error", text: "Use PNG, JPG or WebP photos." });
      return;
    }
    if (files.some((file) => file.size > maxChosenBytes)) {
      setMessage({ kind: "error", text: "Each photo must be 20 MB or smaller." });
      return;
    }
    const chosen = files.slice(0, room);
    setMessage(null);
    startTransition(async () => {
      let added = 0;
      setProgress({ done: 0, total: chosen.length });
      for (const file of chosen) {
        let blob: Blob;
        try {
          blob = await shrink(file);
        } catch {
          setMessage({ kind: "error", text: `${file.name} could not be read. Try another photo.` });
          break;
        }
        const data = new FormData();
        data.set("image", blob, "image");
        const result = await uploadProductImageAction(slug, productId, data).catch(() => null);
        if (!result || !result.ok) {
          setMessage({
            kind: "error",
            text: result?.error ?? "The photo was not added. Try again.",
          });
          break;
        }
        setImages(result.images);
        added += 1;
        setProgress({ done: added, total: chosen.length });
      }
      setProgress(null);
      if (added > 0) {
        const skipped = files.length - chosen.length;
        setMessage((current) =>
          current?.kind === "error"
            ? current
            : {
                kind: "status",
                text:
                  `${added === 1 ? "Photo" : `${added} photos`} added.` +
                  (skipped > 0
                    ? ` ${skipped} not added: the limit is ${maxImagesPerProduct}.`
                    : ""),
              },
        );
      }
    });
  }

  function change(
    work: () => Promise<{ ok: true; images: string[] } | { ok: false; error: string }>,
    done: string,
  ) {
    setMessage(null);
    setConfirming(null);
    startTransition(async () => {
      const result = await work().catch(() => null);
      if (result?.ok) {
        setImages(result.images);
        setMessage({ kind: "status", text: done });
      } else {
        setMessage({ kind: "error", text: result?.error ?? "Something went wrong. Try again." });
      }
    });
  }

  return (
    <section className="flex flex-col gap-4" aria-labelledby={headingId}>
      <div className="flex flex-col gap-1">
        <h3 id={headingId} className="text-body font-semibold text-text">
          Photos
        </h3>
        <p className="text-small text-text-secondary">
          Up to {maxImagesPerProduct}. The first is the cover. Changes save at once.
        </p>
      </div>
      {images.length > 0 ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {images.map((path, index) => {
            const url = productImageUrl(path);
            const label = `Photo ${index + 1} of ${productName}`;
            return (
              <li key={path} className="flex flex-col gap-2">
                <div className="relative aspect-square overflow-hidden rounded-md border border-border bg-muted">
                  {url ? (
                    <Image src={url} alt={label} fill sizes="160px" className="object-cover" />
                  ) : null}
                  {index === 0 ? (
                    <Badge tone="brand" className="absolute top-2 left-2">
                      Cover
                    </Badge>
                  ) : null}
                </div>
                {confirming === path ? (
                  <div className="flex flex-wrap items-center gap-x-3">
                    <span className="text-small text-text">Remove this photo?</span>
                    <button
                      type="button"
                      disabled={pending}
                      aria-label={`Confirm removing photo ${index + 1}`}
                      onClick={() =>
                        change(
                          () => removeProductImageAction(slug, productId, path),
                          "Photo removed.",
                        )
                      }
                      className={cn(linkButton, "text-danger")}
                    >
                      Remove
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirming(null)}
                      className={cn(linkButton, "text-text-secondary")}
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-x-3">
                    {index > 0 ? (
                      <button
                        type="button"
                        disabled={pending}
                        aria-label={`Make photo ${index + 1} the cover`}
                        onClick={() =>
                          change(
                            () => setProductCoverAction(slug, productId, path),
                            "Cover changed.",
                          )
                        }
                        className={cn(linkButton, "text-brand-600")}
                      >
                        Make cover
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={pending}
                      aria-label={`Remove photo ${index + 1}`}
                      onClick={() => setConfirming(path)}
                      className={cn(linkButton, "text-danger")}
                    >
                      Remove
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      {room > 0 ? (
        <label
          className={cn(
            buttonClasses({ variant: "secondary", className: "self-start" }),
            pending ? "pointer-events-none opacity-50" : "cursor-pointer",
            "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-600",
          )}
        >
          {progress ? (
            <LoaderCircle aria-hidden className="animate-spin" strokeWidth={1.5} />
          ) : (
            <ImagePlus aria-hidden strokeWidth={1.5} />
          )}
          {progress ? `Adding ${progress.done + 1} of ${progress.total}` : "Add photos"}
          <input
            ref={input}
            type="file"
            accept={acceptedTypes.join(",")}
            multiple
            disabled={pending}
            className="sr-only"
            onChange={(event) => onFiles(event.target.files)}
          />
        </label>
      ) : (
        <p className="text-small text-text-secondary">
          {maxImagesPerProduct} of {maxImagesPerProduct} photos. Remove one to add another.
        </p>
      )}
      <p
        aria-live="polite"
        className={cn(
          "text-small",
          message?.kind === "error" ? "text-danger" : "text-text-secondary",
        )}
      >
        {message?.text}
      </p>
    </section>
  );
}

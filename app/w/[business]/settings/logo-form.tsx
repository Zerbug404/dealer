"use client";

import Image from "next/image";
import { useRef, useState, useTransition } from "react";
import { removeLogoAction, uploadLogoAction } from "@/modules/accounts/actions";
import { initials } from "@/ui/avatar";
import { Button } from "@/ui/button";

const acceptedTypes = ["image/png", "image/jpeg", "image/webp"];
// The chosen file may be up to 5 MB: the browser crops and shrinks it to a 512 px
// square before upload, so what reaches the server stays far below its 2 MB limit.
const maxBytes = 5 * 1024 * 1024;
const outputSize = 512;

/** Crops the image to a centred square and scales it to 512 px, as WebP (PNG where WebP is unsupported). */
async function squareLogo(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const size = Math.min(side, outputSize);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  context.imageSmoothingQuality = "high";
  context.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    size,
    size,
  );
  bitmap.close();
  const encode = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
  const webp = await encode("image/webp");
  if (webp?.type === "image/webp") return webp;
  const png = await encode("image/png");
  if (!png) throw new Error("The image could not be encoded");
  return png;
}

type LogoFormProps = { slug: string; businessName: string; initialUrl: string | null };

export function LogoForm({ slug, businessName, initialUrl }: LogoFormProps) {
  const [url, setUrl] = useState(initialUrl);
  const [message, setMessage] = useState<{ kind: "error" | "status"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const [action, setAction] = useState<"upload" | "remove" | null>(null);
  const input = useRef<HTMLInputElement>(null);

  function run(kind: "upload" | "remove", work: () => Promise<void>) {
    setAction(kind);
    setMessage(null);
    startTransition(async () => {
      try {
        await work();
      } catch {
        setMessage({ kind: "error", text: "Something went wrong. Try again." });
      }
    });
  }

  function onFile(file: File | undefined) {
    if (input.current) input.current.value = "";
    if (!file) return;
    if (!acceptedTypes.includes(file.type)) {
      setMessage({ kind: "error", text: "Use a PNG, JPG or WebP image." });
      return;
    }
    if (file.size > maxBytes) {
      setMessage({ kind: "error", text: "The image must be 5 MB or smaller." });
      return;
    }
    run("upload", async () => {
      let logo: Blob;
      try {
        logo = await squareLogo(file);
      } catch {
        setMessage({ kind: "error", text: "This image could not be read. Try another file." });
        return;
      }
      const data = new FormData();
      data.set("logo", logo, "logo");
      const result = await uploadLogoAction(slug, data);
      if (result.ok) {
        setUrl(result.logoUrl);
        setMessage({ kind: "status", text: "Logo saved." });
      } else {
        setMessage({ kind: "error", text: result.error });
      }
    });
  }

  function onRemove() {
    run("remove", async () => {
      const result = await removeLogoAction(slug);
      if (result.ok) {
        setUrl(null);
        setMessage({ kind: "status", text: "Logo removed." });
      } else {
        setMessage({ kind: "error", text: result.error });
      }
    });
  }

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-5">
      <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-brand-50 text-title font-semibold text-brand-700">
        {url ? (
          <Image
            src={url}
            alt={`${businessName} logo`}
            width={80}
            height={80}
            className="size-full object-cover"
          />
        ) : (
          <span role="img" aria-label={`${businessName}, no logo yet`}>
            {initials(businessName)}
          </span>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <p id="logo-hint" className="text-small text-text-secondary">
          PNG, JPG or WebP, up to 5 MB. We crop it to a square from the centre.
        </p>
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            type="file"
            accept={acceptedTypes.join(",")}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => onFile(event.target.files?.[0])}
          />
          <Button
            variant="secondary"
            disabled={pending}
            aria-describedby="logo-hint"
            onClick={() => input.current?.click()}
          >
            {pending && action === "upload" ? "Uploading..." : url ? "Change logo" : "Upload logo"}
          </Button>
          {url ? (
            <Button variant="ghost" disabled={pending} onClick={onRemove}>
              {pending && action === "remove" ? "Removing..." : "Remove logo"}
            </Button>
          ) : null}
        </div>
        <p role="alert" className="text-small text-danger empty:sr-only">
          {message?.kind === "error" ? message.text : null}
        </p>
        <p role="status" className="text-small text-text-secondary empty:sr-only">
          {message?.kind === "status" ? message.text : null}
        </p>
      </div>
    </div>
  );
}

"use client";

import Image from "next/image";
import { useEffect, useRef, useState, useTransition } from "react";
import { shrinkImage } from "@/lib/shrink-image";
import { removeLogoAction, uploadLogoAction } from "@/modules/accounts/actions";
import { cn } from "@/lib/cn";
import { initials } from "@/ui/avatar";
import { Button } from "@/ui/button";

const acceptedTypes = ["image/png", "image/jpeg", "image/webp"];
// The chosen file may be up to 5 MB: the browser fits the whole of it within 512 px before
// upload, so what reaches the server stays far below its 2 MB limit.
const maxBytes = 5 * 1024 * 1024;
const outputSize = 512;

type Work = "read" | "save" | "remove";
type LogoFormProps = { slug: string; businessName: string; initialUrl: string | null };

export function LogoForm({ slug, businessName, initialUrl }: LogoFormProps) {
  const [url, setUrl] = useState(initialUrl);
  const [message, setMessage] = useState<{ kind: "error" | "status"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const [action, setAction] = useState<Work | null>(null);
  /** The chosen logo, shown before it is saved. */
  const [chosen, setChosen] = useState<{ logo: Blob; url: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);

  const saveButton = useRef<HTMLButtonElement>(null);

  // A pressed button is disabled while it works, or goes away. The focus then moves to the
  // button that comes next, once that one is enabled.
  const working = useRef(false);
  useEffect(() => {
    if (pending || !working.current) return;
    working.current = false;
    (saveButton.current ?? chooseButton.current)?.focus();
  }, [pending]);

  // Frees the preview when it is replaced, saved or left.
  useEffect(() => (chosen ? () => URL.revokeObjectURL(chosen.url) : undefined), [chosen]);

  function run(kind: Work, work: () => Promise<void>) {
    working.current = true;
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
    run("read", async () => {
      try {
        const logo = await shrinkImage(file, outputSize, "logo");
        setChosen({ logo, url: URL.createObjectURL(logo) });
        setMessage({ kind: "status", text: "This is how your logo will look. Save it to use it." });
      } catch {
        setMessage({ kind: "error", text: "This image could not be read. Try another file." });
      }
    });
  }

  function onSave() {
    if (!chosen) return;
    run("save", async () => {
      const data = new FormData();
      data.set("logo", chosen.logo, "logo");
      const result = await uploadLogoAction(slug, data);
      if (result.ok) {
        setUrl(result.logoUrl);
        setChosen(null);
        setMessage({ kind: "status", text: "Logo saved." });
      } else {
        setMessage({ kind: "error", text: result.error });
      }
    });
  }

  function onCancel() {
    setChosen(null);
    setMessage(null);
    chooseButton.current?.focus();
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

  const shown = chosen?.url ?? url;

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-5">
      <div
        className={cn(
          "flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border text-title font-semibold text-brand-700",
          shown ? "bg-surface" : "bg-brand-50",
        )}
      >
        {shown ? (
          <Image
            src={shown}
            alt={chosen ? "Preview of your new logo" : `${businessName} logo`}
            // Half as large again as the box, so it is sharp on 3x phones.
            width={120}
            height={120}
            // The preview is a file in this browser; only stored logos can be resized.
            unoptimized={chosen !== null}
            className="size-full object-contain"
          />
        ) : (
          <span role="img" aria-label={`${businessName}, no logo yet`}>
            {initials(businessName)}
          </span>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <p id="logo-hint" className="text-small text-text-secondary">
          PNG, JPG or WebP, up to 5 MB. The whole logo is shown. A square one that shows on white
          looks best.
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
          {chosen ? (
            <>
              <Button ref={saveButton} variant="secondary" disabled={pending} onClick={onSave}>
                {pending && action === "save" ? "Saving..." : "Save logo"}
              </Button>
              <Button variant="ghost" disabled={pending} onClick={onCancel}>
                Cancel
              </Button>
            </>
          ) : null}
          <Button
            ref={chooseButton}
            variant={chosen ? "ghost" : "secondary"}
            disabled={pending}
            aria-describedby="logo-hint"
            onClick={() => input.current?.click()}
          >
            {pending && action === "read"
              ? "Reading..."
              : chosen
                ? "Choose another"
                : url
                  ? "Change logo"
                  : "Upload logo"}
          </Button>
          {url && !chosen ? (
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

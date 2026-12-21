"use client";

import { ArrowDown, ArrowUp, ImagePlus, LoaderCircle } from "lucide-react";
import Image from "next/image";
import { useRef, useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import { shrinkImage } from "@/lib/shrink-image";
import { bannerUrl } from "@/lib/storage";
import {
  removeStoreBannerAction,
  uploadStoreBannerAction,
} from "@/modules/accounts/banner-actions";
import {
  maxBannerAltLength,
  maxStoreBanners,
  type StoreBanners,
} from "@/modules/accounts/settings";
import { Button, buttonClasses } from "@/ui/button";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Checkbox } from "@/ui/checkbox";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";

const acceptedTypes = ["image/png", "image/jpeg", "image/webp"];
const maxChosenBytes = 20 * 1024 * 1024;
const bannerMaxSide = 2400;
const linkButton =
  "min-h-touch text-small font-medium hover:underline disabled:opacity-50 sm:min-h-6";

type Props = {
  slug: string;
  banners: StoreBanners;
  onChange: (banners: StoreBanners) => void;
};

/**
 * Banner slides above the store home. Off until the owner turns them on; turning
 * them off keeps the slides. Adding and removing a picture saves at once; order,
 * descriptions and on/off save with the rest of the page.
 */
export function BannersCard({ slug, banners, onChange }: Props) {
  const [message, setMessage] = useState<{ kind: "error" | "status"; text: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [moved, setMoved] = useState("");
  const [pending, startTransition] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const moveButtons = useRef(new Map<string, HTMLButtonElement | null>());
  // Focus targets, so keyboard focus never drops to the page when rows change.
  const removeButtons = useRef(new Map<string, HTMLButtonElement | null>());
  const keepButtons = useRef(new Map<string, HTMLButtonElement | null>());
  const altInputs = useRef(new Map<string, HTMLInputElement | null>());
  const focusLater = (target: () => HTMLElement | null | undefined) =>
    requestAnimationFrame(() => target()?.focus());
  const { slides } = banners;

  function onFile(file: File | undefined) {
    if (input.current) input.current.value = "";
    if (!file) return;
    if (!acceptedTypes.includes(file.type)) {
      setMessage({ kind: "error", text: "Use a PNG, JPG or WebP image." });
      return;
    }
    if (file.size > maxChosenBytes) {
      setMessage({ kind: "error", text: "The image must be 20 MB or smaller." });
      return;
    }
    setMessage(null);
    startTransition(async () => {
      let blob: Blob;
      try {
        blob = await shrinkImage(file, bannerMaxSide);
      } catch {
        setMessage({ kind: "error", text: "This image could not be read. Try another." });
        return;
      }
      const data = new FormData();
      data.set("banner", blob, "banner");
      const result = await uploadStoreBannerAction(slug, data).catch(() => null);
      if (!result?.ok) {
        setMessage({
          kind: "error",
          text: result?.error ?? "The banner was not added. Try again.",
        });
        return;
      }
      // Keep unsaved order and descriptions; add the new slide at the end.
      const added = result.banners.slides.filter(
        (slide) => !slides.some((kept) => kept.path === slide.path),
      );
      onChange({ ...banners, slides: [...slides, ...added] });
      setMessage({
        kind: "status",
        text: "Banner added. Describe it, then save the storefront.",
      });
      const fresh = added[0]?.path;
      if (fresh) focusLater(() => altInputs.current.get(fresh));
    });
  }

  function remove(path: string) {
    setConfirming(null);
    setMessage(null);
    startTransition(async () => {
      const result = await removeStoreBannerAction(slug, path).catch(() => null);
      if (!result?.ok) {
        setMessage({
          kind: "error",
          text: result?.error ?? "The banner was not removed. Try again.",
        });
        return;
      }
      const index = slides.findIndex((slide) => slide.path === path);
      const left = slides.filter((slide) => slide.path !== path);
      onChange({ ...banners, slides: left });
      setMessage({ kind: "status", text: "Banner removed." });
      const next = left[Math.min(index, left.length - 1)];
      focusLater(() => (next ? altInputs.current.get(next.path) : input.current));
    });
  }

  function move(index: number, by: -1 | 1) {
    const next = [...slides];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item!);
    onChange({ ...banners, slides: next });
    const position = index + by;
    setMoved(`Banner moved to position ${position + 1} of ${next.length}.`);
    const edge = position === 0 ? "down" : position === next.length - 1 ? "up" : null;
    if (edge) {
      requestAnimationFrame(() => moveButtons.current.get(`${item!.path}-${edge}`)?.focus());
    }
  }

  return (
    <Card>
      <CardHeader
        title="Banners"
        description={`Up to ${maxStoreBanners} wide pictures above your store home. Optional.`}
      />
      <CardBody>
        <div className="flex flex-col gap-4">
          <Checkbox
            id="banners-enabled"
            label="Show banners on the store home"
            description="When off, your banners are kept but not shown, and the store shows no space for them."
            checked={banners.enabled}
            onChange={(event) => onChange({ ...banners, enabled: event.target.checked })}
          />
          {slides.length > 0 ? (
            <ol className="flex flex-col divide-y divide-border">
              {slides.map((slide, index) => {
                const url = bannerUrl(slide.path);
                const number = index + 1;
                return (
                  <li key={slide.path} className="flex flex-col gap-3 py-4 first:pt-0 sm:flex-row">
                    <div className="relative aspect-banner w-full shrink-0 overflow-hidden rounded-md border border-border bg-muted sm:w-48">
                      {url ? (
                        <Image
                          src={url}
                          alt={slide.alt || `Banner ${number}`}
                          fill
                          sizes="(min-width: 640px) 192px, 100vw"
                          className="object-cover"
                        />
                      ) : null}
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      <Field
                        id={`banner-alt-${index}`}
                        label={`Banner ${number} description`}
                        hint="Read aloud by screen readers. Describe what the picture shows."
                      >
                        <Input
                          ref={(node) => {
                            altInputs.current.set(slide.path, node);
                          }}
                          value={slide.alt}
                          maxLength={maxBannerAltLength}
                          onChange={(event) =>
                            onChange({
                              ...banners,
                              slides: slides.map((item) =>
                                item.path === slide.path
                                  ? { ...item, alt: event.target.value }
                                  : item,
                              ),
                            })
                          }
                        />
                      </Field>
                      {confirming === slide.path ? (
                        <div className="flex flex-wrap items-center gap-x-3">
                          <span className="text-small text-text">Remove this banner?</span>
                          <button
                            type="button"
                            disabled={pending}
                            aria-label={`Confirm removing banner ${number}`}
                            onClick={() => remove(slide.path)}
                            className={cn(linkButton, "text-danger")}
                          >
                            Remove
                          </button>
                          <button
                            type="button"
                            ref={(node) => {
                              keepButtons.current.set(slide.path, node);
                            }}
                            onClick={() => {
                              setConfirming(null);
                              focusLater(() => removeButtons.current.get(slide.path));
                            }}
                            className={cn(linkButton, "text-text-secondary")}
                          >
                            Keep
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            ref={(node) => {
                              moveButtons.current.set(`${slide.path}-up`, node);
                            }}
                            aria-label={`Move banner ${number} up`}
                            disabled={index === 0}
                            onClick={() => move(index, -1)}
                            className="w-touch px-0 sm:w-10"
                          >
                            <ArrowUp aria-hidden strokeWidth={1.5} />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            ref={(node) => {
                              moveButtons.current.set(`${slide.path}-down`, node);
                            }}
                            aria-label={`Move banner ${number} down`}
                            disabled={index === slides.length - 1}
                            onClick={() => move(index, 1)}
                            className="w-touch px-0 sm:w-10"
                          >
                            <ArrowDown aria-hidden strokeWidth={1.5} />
                          </Button>
                          <button
                            type="button"
                            disabled={pending}
                            ref={(node) => {
                              removeButtons.current.set(slide.path, node);
                            }}
                            aria-label={`Remove banner ${number}`}
                            onClick={() => {
                              setConfirming(slide.path);
                              focusLater(() => keepButtons.current.get(slide.path));
                            }}
                            className={cn(linkButton, "ml-2 text-danger")}
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : null}
          {slides.length < maxStoreBanners ? (
            <label
              className={cn(
                buttonClasses({ variant: "secondary", className: "self-start" }),
                pending ? "pointer-events-none opacity-50" : "cursor-pointer",
                "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-600",
              )}
            >
              {pending ? (
                <LoaderCircle aria-hidden className="animate-spin" strokeWidth={1.5} />
              ) : (
                <ImagePlus aria-hidden strokeWidth={1.5} />
              )}
              {pending ? "Saving banner" : "Add banner"}
              <input
                ref={input}
                type="file"
                accept={acceptedTypes.join(",")}
                disabled={pending}
                className="sr-only"
                onChange={(event) => onFile(event.target.files?.[0])}
              />
            </label>
          ) : (
            <p className="text-small text-text-secondary">
              {maxStoreBanners} of {maxStoreBanners} banners. Remove one to add another.
            </p>
          )}
          <p className="text-small text-text-secondary">
            Wide pictures work best, about 3 times as wide as tall. Phones show the middle part, so
            keep text and products near the centre. Adding or removing a banner saves at once;
            order, descriptions and showing them save with Save storefront.
          </p>
          {message ? (
            <p
              role={message.kind === "error" ? "alert" : "status"}
              className={cn(
                "text-small",
                message.kind === "error" ? "text-danger" : "text-text-secondary",
              )}
            >
              {message.text}
            </p>
          ) : null}
          <p aria-live="polite" className="sr-only">
            {moved}
          </p>
        </div>
      </CardBody>
    </Card>
  );
}

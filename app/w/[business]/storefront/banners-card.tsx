"use client";

import { ArrowDown, ArrowUp, ImagePlus, LoaderCircle } from "lucide-react";
import Image from "next/image";
import { useRef, useState, type TransitionStartFunction } from "react";
import { cn } from "@/lib/cn";
import { shrinkImage } from "@/lib/shrink-image";
import { bannerUrl } from "@/lib/storage";
import {
  removeStoreBannerAction,
  removeStoreBannerPhoneAction,
  uploadStoreBannerAction,
  uploadStoreBannerPhoneAction,
} from "@/modules/accounts/banner-actions";
import {
  isBannerLink,
  maxBannerAltLength,
  maxBannerLabelLength,
  maxBannerLinkLength,
  maxStoreBanners,
  phoneSides,
  type PhoneSide,
  type StoreBanner,
  type StoreBanners,
} from "@/modules/accounts/settings";
import { Badge } from "@/ui/badge";
import { Button, buttonClasses } from "@/ui/button";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Checkbox } from "@/ui/checkbox";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";

const acceptedTypes = ["image/png", "image/jpeg", "image/webp"];
const maxChosenBytes = 5 * 1024 * 1024;
const bannerMaxSide = 2400;
const phoneMaxSide = 1600;
const sideLabels: Record<PhoneSide, string> = { left: "Left", middle: "Middle", right: "Right" };
const side: Record<PhoneSide, string> = {
  left: "object-left",
  middle: "object-center",
  right: "object-right",
};
const linkButton =
  "min-h-touch text-small font-medium hover:underline disabled:opacity-50 sm:min-h-6";

/** The form's copy of a slide: saving shows it to buyers, so here it no longer waits. */
export function shownAfterSave(slide: StoreBanner): StoreBanner {
  return { ...slide, waiting: false };
}

/** The problem with a slide's link and button text, shown under the field, or null. */
export function bannerLinkErrors(slide: StoreBanner): { link?: string; label?: string } {
  const link = slide.link.trim();
  const label = slide.label.trim();
  if (link && !isBannerLink(link)) {
    return { link: "Use a web address that starts with https://, or a page of your store." };
  }
  if (link && !label) return { label: "Add button text for the link." };
  if (label && !link) return { link: "Add a link for the button, or clear the button text." };
  return {};
}

type Props = {
  slug: string;
  banners: StoreBanners;
  onChange: (change: (current: StoreBanners) => StoreBanners) => void;
  /** What the store has after a picture was added or removed, which saves at once. */
  onStored: (banners: StoreBanners) => void;
  /** What is stored now, to mark the banners that wait for a save. */
  stored: StoreBanners;
  /** Show every link problem, after a save was refused for one. */
  showErrors?: boolean;
  /** Pictures can't be added or removed now. */
  pending: boolean;
  /** One is being stored or removed through `start`. */
  busy: boolean;
  start: TransitionStartFunction;
};

/**
 * Banner slides above the store home. Off until the owner turns them on; turning
 * them off keeps the slides. A new picture is stored at once but waits for the page to be
 * saved. Removing one, and phone pictures, save at once.
 */
export function BannersCard({
  slug,
  banners,
  onChange,
  onStored,
  stored,
  showErrors = false,
  pending,
  busy,
  start,
}: Props) {
  const [message, setMessage] = useState<{ kind: "error" | "status"; text: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [moved, setMoved] = useState("");
  // Link problems show once the person leaves a link field, not while they type.
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const check = (path: string) => setChecked((before) => new Set(before).add(path));
  // The banner whose phone picture is being saved, and the last phone picture message.
  const [phoneSaving, setPhoneSaving] = useState<string | null>(null);
  const [phoneMessage, setPhoneMessage] = useState<{
    path: string;
    kind: "error" | "status";
    text: string;
  } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const moveButtons = useRef(new Map<string, HTMLButtonElement | null>());
  // Focus targets, so keyboard focus never drops to the page when rows change.
  const removeButtons = useRef(new Map<string, HTMLButtonElement | null>());
  const keepButtons = useRef(new Map<string, HTMLButtonElement | null>());
  const altInputs = useRef(new Map<string, HTMLInputElement | null>());
  const phoneInputs = useRef(new Map<string, HTMLInputElement | null>());
  const focusLater = (target: () => HTMLElement | null | undefined) =>
    requestAnimationFrame(() => target()?.focus());
  const { slides } = banners;
  const update = (path: string, change: Partial<StoreBanner>) =>
    onChange((current) => ({
      ...current,
      slides: current.slides.map((item) => (item.path === path ? { ...item, ...change } : item)),
    }));

  function onFile(file: File | undefined) {
    if (input.current) input.current.value = "";
    if (!file) return;
    if (!acceptedTypes.includes(file.type)) {
      setMessage({ kind: "error", text: "Use a PNG, JPG or WebP image." });
      return;
    }
    if (file.size > maxChosenBytes) {
      setMessage({ kind: "error", text: "The image must be 5 MB or smaller." });
      return;
    }
    setMessage(null);
    start(async () => {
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
      onChange((current) => ({
        ...current,
        slides: [...current.slides, ...added.map(shownAfterSave)],
      }));
      onStored(result.banners);
      setMessage({
        kind: "status",
        text: banners.enabled
          ? "Banner added. Buyers see it after you save."
          : "Banner added. To show it, turn on banners and save.",
      });
      const fresh = added[0]?.path;
      if (fresh) focusLater(() => altInputs.current.get(fresh));
    });
  }

  function remove(path: string) {
    setConfirming(null);
    setMessage(null);
    start(async () => {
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
      onChange((current) => ({
        ...current,
        slides: current.slides.filter((slide) => slide.path !== path),
      }));
      onStored(result.banners);
      setMessage({ kind: "status", text: "Banner removed." });
      const next = left[Math.min(index, left.length - 1)];
      focusLater(() => (next ? altInputs.current.get(next.path) : input.current));
    });
  }

  /** Reads, shrinks and checks a picked picture, or shows why it can't be used. */
  async function prepare(
    file: File | undefined,
    maxSide: number,
    fail: (text: string) => void,
  ): Promise<Blob | null> {
    if (!file) return null;
    if (!acceptedTypes.includes(file.type)) {
      fail("Use a PNG, JPG or WebP image.");
      return null;
    }
    if (file.size > maxChosenBytes) {
      fail("The image must be 5 MB or smaller.");
      return null;
    }
    try {
      return await shrinkImage(file, maxSide);
    } catch {
      fail("This image could not be read. Try another.");
      return null;
    }
  }

  /** Keeps unsaved descriptions, links and order; takes phone pictures from the server. */
  function takePhones(saved: StoreBanners) {
    onStored(saved);
    onChange((current) => ({
      ...current,
      slides: current.slides.map((slide) => ({
        ...slide,
        phonePath: saved.slides.find((item) => item.path === slide.path)?.phonePath ?? "",
      })),
    }));
  }

  function onPhoneFile(path: string, file: File | undefined) {
    const say = (kind: "error" | "status", text: string) => setPhoneMessage({ path, kind, text });
    setMessage(null);
    setPhoneMessage(null);
    setPhoneSaving(path);
    start(async () => {
      try {
        const blob = await prepare(file, phoneMaxSide, (text) => say("error", text));
        if (!blob) return;
        const data = new FormData();
        data.set("banner", blob, "banner");
        const result = await uploadStoreBannerPhoneAction(slug, path, data).catch(() => null);
        if (!result?.ok) {
          say("error", result?.error ?? "The phone picture was not added. Try again.");
          return;
        }
        takePhones(result.banners);
        say("status", "Phone picture added.");
      } finally {
        setPhoneSaving(null);
      }
    });
  }

  function removePhone(path: string) {
    const say = (kind: "error" | "status", text: string) => setPhoneMessage({ path, kind, text });
    setMessage(null);
    setPhoneMessage(null);
    setPhoneSaving(path);
    start(async () => {
      try {
        const result = await removeStoreBannerPhoneAction(slug, path).catch(() => null);
        if (!result?.ok) {
          say("error", result?.error ?? "The phone picture was not removed. Try again.");
          return;
        }
        takePhones(result.banners);
        say("status", "Phone picture removed.");
        focusLater(() => phoneInputs.current.get(path));
      } finally {
        setPhoneSaving(null);
      }
    });
  }

  function move(index: number, by: -1 | 1) {
    const next = [...slides];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item!);
    onChange((current) => ({ ...current, slides: next }));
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
        description={`Up to ${maxStoreBanners} wide pictures above your store home. Each can link to a page. Optional.`}
      />
      <CardBody>
        <div className="flex flex-col gap-4">
          <Checkbox
            id="banners-enabled"
            label="Show banners on the store home"
            description="When off, your banners are kept but not shown, and the store shows no space for them."
            checked={banners.enabled}
            onChange={(event) => {
              const enabled = event.target.checked;
              onChange((current) => ({ ...current, enabled }));
            }}
          />
          {slides.length > 0 ? (
            <ol className="flex flex-col divide-y divide-border">
              {slides.map((slide, index) => {
                const url = bannerUrl(slide.path);
                const phoneUrl = bannerUrl(slide.phonePath);
                const number = index + 1;
                const errors = showErrors || checked.has(slide.path) ? bannerLinkErrors(slide) : {};
                return (
                  <li key={slide.path} className="py-5 first:pt-0">
                    <div
                      role="group"
                      aria-labelledby={`banner-title-${index}`}
                      className="flex flex-col gap-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <h3
                          id={`banner-title-${index}`}
                          className="flex items-center gap-2 text-body font-semibold text-text"
                        >
                          Banner {number} of {slides.length}
                          {stored.slides.some(
                            (item) => item.path === slide.path && item.waiting,
                          ) ? (
                            <Badge tone="warning">
                              {banners.enabled ? "Shown after you save" : "Not saved yet"}
                            </Badge>
                          ) : null}
                        </h3>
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
                      {/* What buyers see, in the shapes the store uses. */}
                      <div className="grid grid-cols-5 gap-3">
                        <figure className="col-span-3 flex flex-col gap-1">
                          <div className="relative aspect-banner overflow-hidden rounded-md border border-border bg-muted">
                            {url ? (
                              <Image
                                src={url}
                                alt={slide.alt || `Banner ${number}`}
                                fill
                                sizes="(min-width: 640px) 440px, 60vw"
                                className="object-cover"
                              />
                            ) : null}
                          </div>
                          <figcaption className="text-small text-text-secondary">
                            On computers
                          </figcaption>
                        </figure>
                        <figure className="col-span-2 flex flex-col gap-1">
                          <div className="relative aspect-banner-phone overflow-hidden rounded-md border border-border bg-muted">
                            {phoneUrl || url ? (
                              <Image
                                src={(phoneUrl || url)!}
                                alt={
                                  phoneUrl
                                    ? `Phone picture for banner ${number}`
                                    : `Banner ${number} on phones`
                                }
                                fill
                                sizes="(min-width: 640px) 440px, 60vw"
                                className={cn(
                                  "object-cover",
                                  phoneUrl ? null : side[slide.phoneSide],
                                )}
                              />
                            ) : null}
                          </div>
                          <figcaption className="text-small text-text-secondary">
                            On phones
                          </figcaption>
                        </figure>
                      </div>
                      <div className="flex min-w-0 flex-col gap-3">
                        {phoneUrl ? null : (
                          <fieldset className="flex flex-col gap-1.5">
                            <legend className="mb-1.5 text-body font-medium text-text">
                              Phones show
                            </legend>
                            <div className="flex gap-2">
                              {phoneSides.map((option) => (
                                <label
                                  key={option}
                                  className={cn(
                                    "inline-flex h-touch flex-1 cursor-pointer items-center justify-center rounded-md border px-4 text-body font-medium has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-600 sm:h-10 sm:flex-none",
                                    option === slide.phoneSide
                                      ? "border-brand-600 bg-brand-50 text-brand-700"
                                      : "border-border bg-surface text-text hover:bg-bg",
                                  )}
                                >
                                  <input
                                    type="radio"
                                    name={`banner-side-${slide.path}`}
                                    value={option}
                                    checked={option === slide.phoneSide}
                                    onChange={() => update(slide.path, { phoneSide: option })}
                                    className="sr-only"
                                  />
                                  {sideLabels[option]}
                                </label>
                              ))}
                            </div>
                          </fieldset>
                        )}
                        <Field
                          id={`banner-alt-${index}`}
                          label="Describe the picture"
                          hint="Read aloud to people who can't see it. For example Red pot on a table."
                        >
                          <Input
                            ref={(node) => {
                              altInputs.current.set(slide.path, node);
                            }}
                            value={slide.alt}
                            maxLength={maxBannerAltLength}
                            onChange={(event) => update(slide.path, { alt: event.target.value })}
                          />
                        </Field>
                        <div className="grid gap-x-4 gap-y-3 sm:grid-cols-3">
                          <Field
                            id={`banner-link-${index}`}
                            label="Button link"
                            hint={`Optional. A page of your store, such as /${slug}/products, or an https:// address.`}
                            error={errors.link}
                            className="sm:col-span-2"
                          >
                            <Input
                              // Text, not type="url": a store path like /acme/products is allowed.
                              inputMode="url"
                              autoComplete="off"
                              value={slide.link}
                              maxLength={maxBannerLinkLength}
                              onChange={(event) => update(slide.path, { link: event.target.value })}
                              onBlur={() => check(slide.path)}
                            />
                          </Field>
                          <Field
                            id={`banner-label-${index}`}
                            label="Button text"
                            hint="Shown on the banner, such as Shop now."
                            error={errors.label}
                          >
                            <Input
                              value={slide.label}
                              maxLength={maxBannerLabelLength}
                              onChange={(event) =>
                                update(slide.path, { label: event.target.value })
                              }
                              onBlur={() => check(slide.path)}
                            />
                          </Field>
                        </div>
                        <div className="flex flex-col gap-2">
                          <div className="flex flex-wrap items-center gap-3">
                            <label
                              className={cn(
                                buttonClasses({ variant: "secondary" }),
                                pending ? "pointer-events-none opacity-50" : "cursor-pointer",
                                "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-600",
                              )}
                            >
                              {phoneSaving === slide.path ? (
                                <LoaderCircle
                                  aria-hidden
                                  className="animate-spin"
                                  strokeWidth={1.5}
                                />
                              ) : (
                                <ImagePlus aria-hidden strokeWidth={1.5} />
                              )}
                              {phoneSaving === slide.path
                                ? "Saving phone picture"
                                : phoneUrl
                                  ? "Replace"
                                  : "Add a phone picture"}
                              <input
                                ref={(node) => {
                                  phoneInputs.current.set(slide.path, node);
                                }}
                                type="file"
                                accept={acceptedTypes.join(",")}
                                disabled={pending}
                                aria-label={
                                  phoneUrl
                                    ? `Replace the phone picture of banner ${number}`
                                    : `Add a phone picture for banner ${number}`
                                }
                                className="sr-only"
                                onChange={(event) => {
                                  const picked = event.target.files?.[0];
                                  event.target.value = "";
                                  onPhoneFile(slide.path, picked);
                                }}
                              />
                            </label>
                            {phoneUrl ? (
                              <button
                                type="button"
                                disabled={pending}
                                aria-label={`Remove phone picture for banner ${number}`}
                                onClick={() => removePhone(slide.path)}
                                className={cn(linkButton, "text-danger")}
                              >
                                Remove phone picture
                              </button>
                            ) : null}
                          </div>
                          <p className="text-small text-text-secondary">
                            {phoneUrl
                              ? "Phones show this picture instead of the wide one. Changing it saves at once."
                              : "Optional, instead of a part of the wide one. Best at 1600 × 800 px. It saves at once."}
                          </p>
                          {phoneMessage?.path === slide.path ? (
                            <p
                              role={phoneMessage.kind === "error" ? "alert" : "status"}
                              className={cn(
                                "text-small",
                                phoneMessage.kind === "error"
                                  ? "text-danger"
                                  : "text-text-secondary",
                              )}
                            >
                              {phoneMessage.text}
                            </p>
                          ) : null}
                        </div>
                      </div>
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
              {busy && !phoneSaving ? (
                <LoaderCircle aria-hidden className="animate-spin" strokeWidth={1.5} />
              ) : (
                <ImagePlus aria-hidden strokeWidth={1.5} />
              )}
              {busy && !phoneSaving ? "Saving banner" : "Add banner"}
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
            PNG, JPG or WebP up to 5 MB, optimised for you. Best at 2400 × 800 px, three times as
            wide as tall. Removing a banner saves at once.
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

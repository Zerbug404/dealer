"use client";

import { ArrowDown, ArrowUp, Check, Eye } from "lucide-react";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import {
  homeSectionLabels,
  maxAnnouncementLength,
  storeAccentLabels,
  storeAccents,
  type HomeSection,
  type StoreAccent,
  type StoreBanners,
  type StorefrontSettings,
} from "@/modules/accounts/settings";
import { discardWaitingBannersAction } from "@/modules/accounts/banner-actions";
import { saveStorefrontSettingsAction } from "@/modules/accounts/storefront-actions";
import { Button } from "@/ui/button";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Checkbox } from "@/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogTrigger, SidePanelContent } from "@/ui/dialog";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";
import { SaveForm } from "@/ui/save-form";
import { useToast } from "@/ui/toast";
import { bannerLinkErrors, BannersCard, shownAfterSave, type PickedKinds } from "./banners-card";
import type { BannerTargets } from "./banner-link-field";
import { StorePreview, type PreviewStore } from "./store-preview";

/** The banners as they are once the page is saved. */
function afterSave(banners: StoreBanners): StoreBanners {
  return { ...banners, slides: banners.slides.map(shownAfterSave) };
}

/** Whether nothing differs that a save would change. */
function sameSettings(a: StorefrontSettings, b: StorefrontSettings): boolean {
  return JSON.stringify(settingsKey(a)) === JSON.stringify(settingsKey(b));
}

/** The settings in a fixed order of fields, so two copies can be compared as text. */
function settingsKey({ accent, announcement, sections, banners }: StorefrontSettings) {
  return [
    accent,
    announcement,
    sections.map(({ kind, enabled }) => [kind, enabled]),
    banners.enabled,
    // Phone pictures are left out: they save on their own.
    banners.slides.map(({ path, alt, link, label, waiting }) => [path, alt, link, label, waiting]),
  ];
}

type Props = {
  slug: string;
  initial: StorefrontSettings;
  /** The owner has saved this page before. */
  everSaved: boolean;
  /** Null when the store can't be shown. */
  preview: PreviewStore | null;
  /** What banners can lead to. */
  targets: BannerTargets;
  /** What stands above the settings. */
  children: ReactNode;
};

/** Accent colour, announcement, banners and home sections, saved together. */
export function StorefrontForm({ slug, initial, everSaved, preview, targets, children }: Props) {
  const [first, setFirst] = useState(!everSaved);
  // What the store has now: the last version the server accepted.
  const [saved, setSaved] = useState(initial);
  const [accent, setAccent] = useState<StoreAccent>(initial.accent);
  const [announcement, setAnnouncement] = useState(initial.announcement);
  const [sections, setSections] = useState<HomeSection[]>(initial.sections);
  const [banners, setBanners] = useState<StoreBanners>(() => afterSave(initial.banners));
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<PickedKinds>({});
  const [checkBanners, setCheckBanners] = useState(false);
  const [pending, startTransition] = useTransition();
  // A banner picture is being stored or removed.
  const [bannersBusy, startBanners] = useTransition();
  const [undoing, setUndoing] = useState(false);
  const keepChanges = useRef<HTMLButtonElement>(null);
  const [moved, setMoved] = useState("");
  const toast = useToast();
  const values: StorefrontSettings = {
    accent,
    announcement,
    sections,
    banners,
    // Set on Customers > Requests; saving this page leaves it as it is.
    askForPricing: initial.askForPricing,
  };
  const unsaved = !sameSettings(values, saved);
  const moveButtons = useRef(new Map<string, HTMLButtonElement | null>());

  function move(index: number, by: -1 | 1) {
    const item = sections[index]!;
    const next = [...sections];
    next.splice(index, 1);
    next.splice(index + by, 0, item);
    setSections(next);
    const position = index + by;
    setMoved(
      `${homeSectionLabels[item.kind].title} moved to position ${position + 1} of ${next.length}.`,
    );
    // At the top or bottom the pressed button turns off; keep focus on the item.
    const edge = position === 0 ? "down" : position === next.length - 1 ? "up" : null;
    if (edge) {
      requestAnimationFrame(() => moveButtons.current.get(`${item.kind}-${edge}`)?.focus());
    }
  }

  // New banners that buyers have never seen. Undoing deletes them, so it asks first.
  const waiting = saved.banners.slides.filter((slide) => slide.waiting);
  const newBanners = waiting.length === 1 ? "the new banner" : `${waiting.length} new banners`;

  /** Puts every field back to `to`. */
  function reset(to: StoreBanners) {
    setAccent(saved.accent);
    setAnnouncement(saved.announcement);
    setSections(saved.sections);
    setBanners(to);
    setPicked({});
    setError(null);
    setCheckBanners(false);
  }

  function undoAndDelete() {
    setUndoing(false);
    setError(null);
    startTransition(async () => {
      const paths = waiting.map((slide) => slide.path);
      const result = await discardWaitingBannersAction(slug, paths).catch(() => null);
      if (!result?.ok) {
        setError(result?.error ?? "Your changes were not undone. Try again.");
        return;
      }
      setSaved((current) => ({ ...current, banners: result.banners }));
      reset(afterSave(result.banners));
    });
  }

  function save() {
    setError(null);
    const broken = banners.slides.findIndex(
      (slide) => Object.keys(bannerLinkErrors(slide, picked[slide.path])).length > 0,
    );
    if (broken >= 0) {
      setCheckBanners(true);
      setError(`Check what the button opens and its text for banner ${broken + 1}.`);
      const slide = banners.slides[broken]!;
      const field = bannerLinkErrors(slide, picked[slide.path]).link ? "link" : "label";
      requestAnimationFrame(() => document.getElementById(`banner-${field}-${broken}`)?.focus());
      return;
    }
    startTransition(async () => {
      const result = await saveStorefrontSettingsAction(slug, values).catch(() => null);
      if (result?.ok) {
        setSaved(values);
        setFirst(false);
        setCheckBanners(false);
        toast({ tone: "success", title: "Storefront saved" });
      } else {
        setError(result?.error ?? "The storefront was not saved. Try again.");
      }
    });
  }

  const drawn = preview ? <StorePreview preview={preview} settings={values} /> : null;

  return (
    <div className="flex items-start gap-6">
      <SaveForm
        label="Store design"
        saveLabel="Save storefront"
        unsaved={unsaved}
        first={first}
        pending={pending}
        error={error}
        onSave={save}
        busy={bannersBusy}
        onUndo={() => (waiting.length > 0 ? setUndoing(true) : reset(saved.banners))}
        // New banners stay stored, still hidden from buyers, for the next visit.
        onDiscard={() => reset(saved.banners)}
        action={
          drawn ? (
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="ghost" className="xl:hidden">
                  <Eye aria-hidden strokeWidth={1.5} />
                  Preview
                </Button>
              </DialogTrigger>
              <SidePanelContent title="Preview" description="Buyers see this after you save.">
                {drawn}
              </SidePanelContent>
            </Dialog>
          ) : null
        }
        className="max-w-3xl min-w-0 flex-1"
      >
        {children}
        <Card>
          <CardHeader
            title="Accent colour"
            description="Colours your store's buttons, links and selected items."
          />
          <CardBody>
            <fieldset>
              <legend className="sr-only">Accent colour</legend>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {storeAccents.map((option) => {
                  const chosen = option === accent;
                  return (
                    <label
                      key={option}
                      data-accent={option}
                      className={cn(
                        "flex min-h-touch cursor-pointer items-center gap-3 rounded-md border px-3 py-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
                        chosen
                          ? "border-accent bg-accent-tint"
                          : "border-border hover:border-border-strong",
                      )}
                    >
                      <input
                        type="radio"
                        name="accent"
                        value={option}
                        checked={chosen}
                        onChange={() => setAccent(option)}
                        className="sr-only"
                      />
                      <span
                        aria-hidden
                        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent text-text-on-brand"
                      >
                        {chosen ? <Check className="size-4" strokeWidth={2} /> : null}
                      </span>
                      <span className="text-body font-medium text-text">
                        {storeAccentLabels[option]}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Announcement"
            description="One line at the top of your store home. Leave empty to hide it."
          />
          <CardBody>
            <Field
              id="storefront-announcement"
              label="Announcement text"
              hint={`${announcement.length} of ${maxAnnouncementLength} characters`}
            >
              <Input
                value={announcement}
                maxLength={maxAnnouncementLength}
                placeholder="For example Free delivery in Colombo"
                onChange={(event) => setAnnouncement(event.target.value)}
              />
            </Field>
          </CardBody>
        </Card>

        <BannersCard
          targets={targets}
          picked={picked}
          onPicked={(path, kind) => setPicked((current) => ({ ...current, [path]: kind }))}
          slug={slug}
          accent={accent}
          banners={banners}
          onChange={setBanners}
          stored={saved.banners}
          onStored={(stored) => setSaved((current) => ({ ...current, banners: stored }))}
          showErrors={checkBanners}
          pending={pending || bannersBusy}
          busy={bannersBusy}
          start={startBanners}
        />

        <Card>
          <CardHeader
            title="Home sections"
            description="Turn sections on or off and set their order. Empty sections stay hidden."
          />
          <CardBody>
            <ol className="flex flex-col divide-y divide-border">
              {sections.map((section, index) => {
                const label = homeSectionLabels[section.kind];
                return (
                  <li key={section.kind} className="flex items-center gap-3">
                    <Checkbox
                      id={`section-${section.kind}`}
                      label={label.title}
                      description={label.description}
                      checked={section.enabled}
                      onChange={(event) => {
                        const enabled = event.target.checked;
                        setSections((current) =>
                          current.map((item) =>
                            item.kind === section.kind ? { ...item, enabled } : item,
                          ),
                        );
                      }}
                      className="flex-1"
                    />
                    <div className="flex gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        ref={(node) => {
                          moveButtons.current.set(`${section.kind}-up`, node);
                        }}
                        aria-label={`Move ${label.title} up`}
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
                          moveButtons.current.set(`${section.kind}-down`, node);
                        }}
                        aria-label={`Move ${label.title} down`}
                        disabled={index === sections.length - 1}
                        onClick={() => move(index, 1)}
                        className="w-touch px-0 sm:w-10"
                      >
                        <ArrowDown aria-hidden strokeWidth={1.5} />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ol>
            <p aria-live="polite" className="sr-only">
              {moved}
            </p>
          </CardBody>
        </Card>
      </SaveForm>
      <Dialog open={undoing} onOpenChange={setUndoing}>
        <DialogContent
          title={`Undo changes and delete ${newBanners}?`}
          description="Buyers have not seen them yet. Deleted pictures can't be brought back."
          onOpenAutoFocus={(event) => {
            // Start on the safe choice.
            event.preventDefault();
            keepChanges.current?.focus();
          }}
          footer={
            <>
              <DialogClose asChild>
                <Button variant="secondary" ref={keepChanges}>
                  Keep editing
                </Button>
              </DialogClose>
              <Button variant="danger" onClick={undoAndDelete}>
                Undo and delete
              </Button>
            </>
          }
        />
      </Dialog>
      {drawn ? (
        <aside
          aria-labelledby="store-preview"
          className="sticky top-22 hidden w-80 shrink-0 xl:block"
        >
          <h2 id="store-preview" className="mb-3 text-title-sm font-semibold text-text">
            Preview
          </h2>
          {drawn}
        </aside>
      ) : null}
    </div>
  );
}

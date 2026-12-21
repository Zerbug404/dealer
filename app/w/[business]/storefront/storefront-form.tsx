"use client";

import { ArrowDown, ArrowUp, Check } from "lucide-react";
import { useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import {
  homeSectionLabels,
  maxAnnouncementLength,
  storeAccentLabels,
  storeAccents,
  type HomeSection,
  type StoreAccent,
  type StorefrontSettings,
} from "@/modules/accounts/settings";
import { saveStorefrontSettingsAction } from "@/modules/accounts/storefront-actions";
import { Button } from "@/ui/button";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Checkbox } from "@/ui/checkbox";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";
import { useToast } from "@/ui/toast";

type Props = { slug: string; initial: StorefrontSettings };

/** Accent colour, announcement and home sections, saved together. */
export function StorefrontForm({ slug, initial }: Props) {
  const [accent, setAccent] = useState<StoreAccent>(initial.accent);
  const [announcement, setAnnouncement] = useState(initial.announcement);
  const [sections, setSections] = useState<HomeSection[]>(initial.sections);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const toast = useToast();

  function move(index: number, by: -1 | 1) {
    setSections((current) => {
      const next = [...current];
      const [item] = next.splice(index, 1);
      next.splice(index + by, 0, item!);
      return next;
    });
  }

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await saveStorefrontSettingsAction(slug, {
        accent,
        announcement,
        sections,
      }).catch(() => null);
      if (result?.ok) {
        toast({ tone: "success", title: "Storefront saved" });
      } else {
        setError(result?.error ?? "The storefront was not saved. Try again.");
      }
    });
  }

  return (
    <form
      className="flex max-w-3xl flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      {error ? (
        <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-body text-danger">
          {error}
        </p>
      ) : null}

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
            live
          >
            <Input
              value={announcement}
              maxLength={maxAnnouncementLength}
              placeholder="For example: Free delivery in Colombo on orders over Rs 50,000"
              onChange={(event) => setAnnouncement(event.target.value)}
            />
          </Field>
        </CardBody>
      </Card>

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
                <li key={section.kind} className="flex items-center gap-3 py-2">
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
        </CardBody>
      </Card>

      <div className="flex">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Save storefront"}
        </Button>
      </div>
    </form>
  );
}

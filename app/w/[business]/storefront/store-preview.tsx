"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import type { StorefrontSettings } from "@/modules/accounts/settings";
import type { StoreHome, StoreSummary } from "@/modules/storefront/queries";
import { headerStore } from "../../../s/[store]/header-store";
import { HomeContent } from "../../../s/[store]/home-content";
import { StoreCartProvider } from "../../../s/[store]/store-cart";
import { StoreIdentity } from "../../../s/[store]/store-header";
import { DeviceFrame } from "./device-frame";

const screens = {
  phone: { label: "Phone", width: 360, height: 640 },
  computer: { label: "Computer", width: 1280, height: 960 },
} as const;
type Screen = keyof typeof screens;

/** What buyers can see now, for drawing the store home with other settings. */
export type PreviewStore = {
  store: StoreSummary;
  /** The products of both sections, also when a section is off. */
  home: StoreHome;
  /** The contact buttons beside the store's name. */
  actions: ReactNode;
};

/** The store home with the settings in the form, before they are saved. */
export function StorePreview({
  preview,
  settings,
}: {
  preview: PreviewStore;
  settings: StorefrontSettings;
}) {
  const [screen, setScreen] = useState<Screen>("phone");
  const { label, width, height } = screens[screen];
  const store = { ...preview.store, storefront: settings };
  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Preview size" className="flex gap-2">
        {(Object.keys(screens) as Screen[]).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={option === screen}
            onClick={() => setScreen(option)}
            className={cn(
              "inline-flex h-touch flex-1 items-center justify-center rounded-md border px-4 text-body font-medium sm:h-10",
              option === screen
                ? "border-brand-600 bg-brand-50 text-brand-700"
                : "border-border bg-surface text-text hover:bg-bg",
            )}
          >
            {screens[option].label}
          </button>
        ))}
      </div>
      <DeviceFrame title={`Store preview, ${label.toLowerCase()}`} width={width} height={height}>
        <StoreCartProvider slug={store.slug} storeId={store.id}>
          <div data-accent={settings.accent} className="flex flex-1 flex-col bg-bg">
            <StoreIdentity store={headerStore(store)} actions={preview.actions} preview />
            <div className="mx-auto flex w-full max-w-content flex-1 flex-col gap-6 px-4 pt-3 pb-8 lg:px-6 lg:pt-5 lg:pb-12">
              <HomeContent store={store} home={preview.home} />
            </div>
          </div>
        </StoreCartProvider>
      </DeviceFrame>
      <p className="text-small text-text-secondary">
        Your store home with the changes on this page. It scrolls, but its buttons do nothing here.
      </p>
    </div>
  );
}

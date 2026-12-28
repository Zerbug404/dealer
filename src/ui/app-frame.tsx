"use client";

import { Menu } from "lucide-react";
import { useState, type ReactNode } from "react";
import { BottomBar, BottomBarButton } from "./bottom-bar";
import { Dialog, DialogTrigger, NavPanelContent } from "./dialog";
import { Logo } from "./logo";
import { ToastProvider } from "./toast";

/** The inside of the dark sidebar: the logo, then what the area puts below it. */
export function SidebarColumn({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-full flex-col gap-6 px-4 py-5">
      <span className="flex h-touch items-center px-2 pr-12 text-text-on-brand lg:pr-2">
        <Logo />
      </span>
      {children}
    </div>
  );
}

/**
 * The frame of a signed-in area: a dark sidebar on desktop, a bottom bar with the same
 * menu under More on phones, and a top bar. Each area brings its own menu.
 */
export function AppFrame({
  sidebar,
  title,
  topBar,
  bar,
  inBar,
  children,
}: {
  /** Draws the sidebar. On phones it is a panel that `onNavigate` closes. */
  sidebar: (onNavigate?: () => void) => ReactNode;
  /** Names the area in the top bar of phones, where the sidebar is hidden. */
  title: ReactNode;
  topBar: ReactNode;
  /** The links of the bottom bar, before More. */
  bar: ReactNode;
  /** One of those links leads to this page. Every other page is reached through More. */
  inBar: boolean;
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className="flex flex-1">
      <aside className="hidden w-sidebar shrink-0 lg:block print:hidden">
        <div className="fixed inset-y-0 left-0 w-sidebar overflow-y-auto bg-brand-900">
          {sidebar()}
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-border bg-surface px-4 lg:px-6 print:hidden">
          <span className="min-w-0 flex-1 truncate text-body font-semibold text-text lg:hidden">
            {title}
          </span>
          <div className="ml-auto flex items-center gap-1 lg:ml-0 lg:flex-1">{topBar}</div>
        </header>
        <main className="mx-auto w-full max-w-content flex-1 px-4 py-6 lg:px-6 lg:py-8 print:max-w-none print:p-0">
          <ToastProvider aboveBar>{children}</ToastProvider>
        </main>
        <BottomBar label="Main">
          {bar}
          <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
            <DialogTrigger asChild>
              <BottomBarButton icon={Menu} label="More" active={!inBar} />
            </DialogTrigger>
            <NavPanelContent title="Menu">{sidebar(() => setMenuOpen(false))}</NavPanelContent>
          </Dialog>
        </BottomBar>
      </div>
    </div>
  );
}

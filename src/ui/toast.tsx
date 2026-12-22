"use client";

import { CircleAlert, CircleCheck, X } from "lucide-react";
import { Toast as ToastPrimitive } from "radix-ui";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

type ToastTone = "success" | "error";
type ToastMessage = { id: number; tone: ToastTone; title: string; description?: string };
type ShowToast = (toast: Omit<ToastMessage, "id">) => void;

const ToastContext = createContext<ShowToast | null>(null);

/** Shows a short message after an action, e.g. `toast({ tone: "success", title: "Invite link copied" })`. */
export function useToast(): ShowToast {
  const show = useContext(ToastContext);
  if (!show) throw new Error("useToast must be used inside <ToastProvider>");
  return show;
}

let nextId = 1;

/** `aboveBar`: the screen has a bottom bar, so on phones messages show above it. */
export function ToastProvider({ children, aboveBar }: { children: ReactNode; aboveBar?: boolean }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const show = useCallback<ShowToast>((toast) => {
    setToasts((current) => [...current, { ...toast, id: nextId++ }]);
  }, []);
  const remove = (id: number) => setToasts((current) => current.filter((t) => t.id !== id));

  return (
    <ToastContext.Provider value={show}>
      <ToastPrimitive.Provider duration={5000} label="Notification">
        {children}
        {toasts.map((toast) => {
          const Icon = toast.tone === "success" ? CircleCheck : CircleAlert;
          return (
            <ToastPrimitive.Root
              key={toast.id}
              type={toast.tone === "error" ? "foreground" : "background"}
              onOpenChange={(open) => {
                if (!open) remove(toast.id);
              }}
              className="flex animate-slide-in-up items-start gap-3 rounded-lg border border-border bg-surface p-4 shadow-overlay"
            >
              <Icon
                aria-hidden
                strokeWidth={1.5}
                className={cn(
                  "mt-0.5 size-5 shrink-0",
                  toast.tone === "success" ? "text-brand-600" : "text-danger",
                )}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <ToastPrimitive.Title className="text-body font-medium text-text">
                  {toast.title}
                </ToastPrimitive.Title>
                {toast.description ? (
                  <ToastPrimitive.Description className="text-small text-text-secondary">
                    {toast.description}
                  </ToastPrimitive.Description>
                ) : null}
              </div>
              <ToastPrimitive.Close
                aria-label="Dismiss"
                className="-m-2 flex size-touch shrink-0 items-center justify-center rounded-md text-text-secondary hover:bg-muted hover:text-text sm:size-10"
              >
                <X aria-hidden className="size-4" strokeWidth={1.5} />
              </ToastPrimitive.Close>
            </ToastPrimitive.Root>
          );
        })}
        <ToastPrimitive.Viewport
          className={cn(
            "fixed right-0 bottom-0 z-50 flex w-full flex-col gap-3 p-4 outline-none sm:max-w-sm sm:p-6",
            aboveBar && "max-lg:bottom-bottom-bar max-lg:mb-safe-bottom",
          )}
        />
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  );
}

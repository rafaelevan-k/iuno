"use client";

import { toast as sonner, Toaster as SonnerToaster } from "sonner";
import { Icon } from "@/components/icons";

/** Render once, near the root of the layout that shows toasts. */
function Toaster() {
  return (
    <SonnerToaster
      position="bottom-right"
      // Above the navigation at the bottom of small screens: an error stays until it is dismissed.
      className="[--above-navigation:calc(96px+env(safe-area-inset-bottom))] lg:[--above-navigation:24px]"
      offset={{ bottom: "var(--above-navigation)" }}
      mobileOffset={{ bottom: "var(--above-navigation)" }}
      containerAriaLabel="Notifikasi"
      icons={{ success: <Icon name="check" className="size-4 text-positive" />, error: <Icon name="activity" className="size-4 text-negative" />, info: <Icon name="info" className="size-4 text-iuno-blue-soft" />, close: <Icon name="close" className="size-4" /> }}
      toastOptions={{
        unstyled: true,
        closeButton: true,
        closeButtonAriaLabel: "Tutup notifikasi",
        classNames: {
          toast: "flex w-[min(410px,calc(100vw-32px))] items-start gap-3 rounded-lg border bg-popover p-4 pr-14 font-sans text-popover-foreground shadow-toast",
          success: "border-positive/32",
          error: "border-negative/38",
          info: "border-iuno-blue/45",
          icon: "mt-0.5 shrink-0",
          content: "grid gap-1",
          title: "text-sm font-strong",
          description: "text-sm leading-normal text-muted-foreground",
          actionButton: "ml-auto min-h-touch shrink-0 cursor-pointer self-center rounded-md px-3 text-sm font-strong text-iuno-blue-soft hover:text-foreground focus-visible:-outline-offset-3",
          closeButton: "absolute top-1.5 right-1.5 grid size-touch cursor-pointer place-items-center rounded-md text-muted-foreground hover:text-foreground focus-visible:-outline-offset-3",
        },
      }}
    />
  );
}

/** `event.preventDefault()` keeps the message on the page after the click. */
type Action = { label: string; onClick: (event: React.MouseEvent<HTMLButtonElement>) => void };

/** Errors stay until dismissed, so they are not missed. A message with an action stays longer. */
const toast = {
  success: (title: string, description?: string, action?: Action) => sonner.success(title, { description, duration: action ? 15_000 : 5000, action }),
  error: (title: string, description?: string, action?: Action) => sonner.error(title, { description, duration: Infinity, action }),
  /** Why nothing happened. Pressing again does not add another one. */
  info: (title: string, description?: string) => sonner.info(title, { id: "info", description, duration: 6000 }),
  /** For something that can wait. There is only one at a time, and it stays until dismissed. */
  notice: (title: string, description: string, action: Action) => sonner.info(title, { id: "notice", icon: <Icon name="moon" className="size-4 text-moonlight" />, description, duration: Infinity, action }),
  dismiss: sonner.dismiss,
};

export { toast, Toaster };

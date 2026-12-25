"use client";

import { cva, type VariantProps } from "class-variance-authority";
import { Dialog as DrawerPrimitive } from "radix-ui";
import { DialogDescription, DialogFooter, DialogHeader, DialogOverlay, DialogTitle } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";

const Drawer = DrawerPrimitive.Root;
const DrawerTrigger = DrawerPrimitive.Trigger;
const DrawerClose = DrawerPrimitive.Close;
const DrawerHeader = DialogHeader;
const DrawerTitle = DialogTitle;
const DrawerDescription = DialogDescription;
const DrawerFooter = DialogFooter;

const drawerVariants = cva(
  "fixed z-100 flex flex-col gap-5 overflow-y-auto border-border bg-popover p-6 text-popover-foreground shadow-dialog outline-none data-[state=closed]:animate-out data-[state=open]:animate-in data-[state=open]:duration-(--duration-slow)",
  {
    variants: {
      side: {
        left: "inset-y-0 left-0 w-[min(300px,88vw)] pl-[max(24px,env(safe-area-inset-left))] pt-[calc(24px+env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))] border-r data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left",
        right: "inset-y-0 right-0 w-[min(420px,92vw)] pr-[max(24px,env(safe-area-inset-right))] pt-[calc(24px+env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))] border-l data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right",
        bottom: "inset-x-0 bottom-0 max-h-[88dvh] rounded-t-2xl border-t pb-[max(24px,env(safe-area-inset-bottom))] data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom",
      },
    },
    defaultVariants: { side: "right" },
  },
);

/** Needs a DrawerTitle; screen readers announce it when the drawer opens. */
function DrawerContent({ className, children, side, ...props }: React.ComponentProps<typeof DrawerPrimitive.Content> & VariantProps<typeof drawerVariants>) {
  return (
    <DrawerPrimitive.Portal>
      <DialogOverlay />
      <DrawerPrimitive.Content data-slot="drawer-content" className={cn(drawerVariants({ side }), className)} {...props}>
        {children}
        <DrawerPrimitive.Close asChild><IconButton icon="close" label="Tutup panel" className={cn("absolute top-4 right-4", side !== "bottom" && "top-[calc(16px+env(safe-area-inset-top))]", side !== "left" && "right-[max(16px,env(safe-area-inset-right))]")} /></DrawerPrimitive.Close>
      </DrawerPrimitive.Content>
    </DrawerPrimitive.Portal>
  );
}

export { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle, DrawerTrigger };

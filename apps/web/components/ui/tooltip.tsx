"use client";

import { Tooltip as TooltipPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

/** Extra help only: touch screens have no hover, so never put required information here. */
function Tooltip({ delayDuration = 300, ...props }: React.ComponentProps<typeof TooltipPrimitive.Root> & { delayDuration?: number }) {
  return <TooltipPrimitive.Provider delayDuration={delayDuration}><TooltipPrimitive.Root {...props} /></TooltipPrimitive.Provider>;
}

const TooltipTrigger = TooltipPrimitive.Trigger;

function TooltipContent({ className, sideOffset = 6, ...props }: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content data-slot="tooltip-content" sideOffset={sideOffset} className={cn("z-120 max-w-70 rounded-sm border border-border bg-popover px-3 py-2 text-xs leading-normal text-popover-foreground shadow-toast animate-in fade-in-0", className)} {...props} />
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipContent, TooltipTrigger };

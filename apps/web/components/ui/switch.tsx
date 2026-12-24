"use client";

import { Switch as SwitchPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

/** For something that changes at once, without a button to save it. The track is 24px high; the invisible area around it makes the target 44px. */
function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root data-slot="switch" className={cn("relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-pill border border-input bg-background/60 px-0.5 transition-colors duration-(--duration-base) after:absolute after:-inset-x-1 after:-inset-y-2.5 disabled:cursor-not-allowed disabled:opacity-55 data-[state=checked]:border-iuno-blue-soft data-[state=checked]:bg-iuno-blue-soft", className)} {...props}>
      <SwitchPrimitive.Thumb className="block size-4.5 rounded-full bg-muted-foreground transition-transform duration-(--duration-base) data-[state=checked]:translate-x-5 data-[state=checked]:bg-on-moon" />
    </SwitchPrimitive.Root>
  );
}

export { Switch };

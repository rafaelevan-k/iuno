"use client";

import { Checkbox as CheckboxPrimitive } from "radix-ui";
import { Icon } from "@/components/icons";
import { cn } from "@/lib/utils";

/** The box is 20px; the invisible area around it makes the target 44px. */
function Checkbox({ className, ...props }: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root data-slot="checkbox" className={cn("relative grid size-5 shrink-0 cursor-pointer place-items-center rounded-xs border border-input bg-background/60 transition-colors duration-(--duration-base) after:absolute after:-inset-[13px] disabled:cursor-not-allowed disabled:opacity-55 aria-invalid:border-destructive data-[state=checked]:border-iuno-blue-soft data-[state=checked]:bg-iuno-blue-soft data-[state=checked]:text-on-moon", className)} {...props}>
      <CheckboxPrimitive.Indicator><Icon name="check" strokeWidth={2.6} className="size-3.5" /></CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };

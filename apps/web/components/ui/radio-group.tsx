"use client";

import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

function RadioGroup({ className, ...props }: React.ComponentProps<typeof RadioGroupPrimitive.Root>) {
  return <RadioGroupPrimitive.Root data-slot="radio-group" className={cn("grid gap-6", className)} {...props} />;
}

/** The circle is 20px; the invisible area around it makes the target 44px. */
function RadioGroupItem({ className, ...props }: React.ComponentProps<typeof RadioGroupPrimitive.Item>) {
  return (
    <RadioGroupPrimitive.Item data-slot="radio-group-item" className={cn("relative grid size-5 shrink-0 cursor-pointer place-items-center rounded-full border border-input bg-white/4 transition-colors duration-(--duration-base) after:absolute after:-inset-[13px] disabled:cursor-not-allowed disabled:opacity-55 data-[state=checked]:border-iuno-blue-soft", className)} {...props}>
      <RadioGroupPrimitive.Indicator className="size-2.5 rounded-full bg-iuno-blue-soft" />
    </RadioGroupPrimitive.Item>
  );
}

export { RadioGroup, RadioGroupItem };

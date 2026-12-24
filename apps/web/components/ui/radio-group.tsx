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

/** An answer that can be pressed anywhere on its frame. */
function RadioCard({ children, id, ...props }: React.ComponentProps<typeof RadioGroupPrimitive.Item> & { id: string }) {
  return (
    <label
      htmlFor={id}
      className="flex min-h-touch cursor-pointer items-center gap-3 rounded-md border border-border px-4 py-2.5 text-sm leading-snug transition-colors duration-(--duration-base) hover:border-iuno-blue/35 has-disabled:cursor-not-allowed has-data-[state=checked]:border-iuno-blue-soft has-data-[state=checked]:bg-iuno-blue/8"
    >
      <RadioGroupItem id={id} {...props} />
      <span className="grid min-w-0 gap-0.5">{children}</span>
    </label>
  );
}

export { RadioCard, RadioGroup, RadioGroupItem };

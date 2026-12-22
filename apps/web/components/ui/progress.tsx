"use client";

import { Progress as ProgressPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

/** Needs an accessible name: pass aria-label or aria-labelledby. */
function Progress({ className, value, max = 100, ...props }: React.ComponentProps<typeof ProgressPrimitive.Root>) {
  const percent = Math.min(100, Math.max(0, ((value ?? 0) / max) * 100));
  return (
    <ProgressPrimitive.Root data-slot="progress" value={value} max={max} className={cn("h-1 w-full overflow-hidden rounded-pill bg-iuno-blue-soft/10", className)} {...props}>
      <ProgressPrimitive.Indicator className="h-full rounded-pill bg-linear-to-r from-[#274d8b] to-[#79a9ff] transition-[width] duration-(--duration-slow)" style={{ width: `${percent}%` }} />
    </ProgressPrimitive.Root>
  );
}

export { Progress };

"use client";

import { Progress as ProgressPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

/** Needs an accessible name: pass aria-label or aria-labelledby. */
function Progress({ className, value, max = 100, ...props }: React.ComponentProps<typeof ProgressPrimitive.Root>) {
  const percent = Math.min(100, Math.max(0, ((value ?? 0) / max) * 100));
  return (
    <ProgressPrimitive.Root data-slot="progress" value={value} max={max} className={cn("bar-track h-2 w-full overflow-hidden rounded-pill bg-crater", className)} {...props}>
      <ProgressPrimitive.Indicator className="h-full origin-left animate-grow rounded-pill bg-iuno-blue-soft transition-[width] duration-(--duration-slow)" style={{ width: `${percent}%` }} />
    </ProgressPrimitive.Root>
  );
}

export { Progress };

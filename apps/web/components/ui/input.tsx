import { cn } from "@/lib/utils";

// 16px on small screens: iOS zooms the page when a smaller field gets focus.
const fieldClassName =
  "w-full min-w-0 rounded-md border border-input bg-background/60 px-3.5 text-base text-foreground transition-[border-color,box-shadow] duration-(--duration-base) outline-none placeholder:text-muted-foreground focus-visible:border-iuno-blue focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-55 aria-invalid:border-destructive aria-invalid:ring-destructive/30 md:text-sm";

function Input({ className, ...props }: React.ComponentProps<"input">) {
  return <input data-slot="input" className={cn(fieldClassName, "h-touch scheme-dark", className)} {...props} />;
}

export { fieldClassName, Input };

import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva("inline-flex w-max items-center gap-1.5 rounded-pill border px-2.5 py-1 text-xs [&_svg]:size-3", {
  variants: {
    variant: {
      default: "border-iuno-blue/20 bg-iuno-blue/8 text-iuno-blue-soft",
      neutral: "border-border bg-white/2 text-muted-foreground",
      positive: "border-positive/30 bg-positive/8 text-positive",
      warning: "border-warning/30 bg-warning/8 text-warning",
      negative: "border-negative/30 bg-negative/8 text-negative",
    },
  },
  defaultVariants: { variant: "default" },
});

function Badge({ className, variant, ...props }: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };

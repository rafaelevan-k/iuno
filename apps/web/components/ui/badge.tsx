import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva("inline-flex w-fit max-w-full items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-xs font-medium [&_svg]:size-3.5", {
  variants: {
    variant: {
      default: "bg-iuno-blue/16 text-iuno-blue-soft",
      neutral: "bg-crater text-moon-muted",
      positive: "bg-positive/12 text-positive",
      warning: "bg-warning/12 text-warning",
      negative: "bg-negative/12 text-negative",
    },
  },
  defaultVariants: { variant: "default" },
});

function Badge({ className, variant, ...props }: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };

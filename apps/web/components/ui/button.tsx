import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex min-h-touch shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md text-sm font-strong whitespace-nowrap transition-[color,background-color,border-color,box-shadow,transform] duration-(--duration-base) focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-55 aria-disabled:cursor-not-allowed aria-disabled:opacity-55 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground enabled:hover:-translate-y-px enabled:hover:shadow-[0_8px_25px_rgba(167,199,255,0.14)]",
        secondary: "border border-border bg-secondary text-secondary-foreground enabled:hover:border-iuno-blue/35",
        outline: "border border-border bg-transparent text-muted-foreground enabled:hover:border-iuno-blue/35 enabled:hover:text-foreground",
        ghost: "bg-transparent text-muted-foreground enabled:hover:bg-accent enabled:hover:text-foreground",
        destructive: "border border-destructive/32 bg-[rgba(112,31,48,0.32)] text-[#ffdce0] enabled:hover:border-destructive/60",
        link: "bg-transparent text-iuno-blue-soft underline-offset-4 enabled:hover:underline",
      },
      size: { default: "px-4", lg: "min-h-13 px-6 text-base", icon: "size-touch p-0 [&_svg]:size-5" },
    },
    defaultVariants: { variant: "primary", size: "default" },
  },
);

type ButtonProps = React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & {
  /** Renders the child (for example a Link) with the button's styles. */
  asChild?: boolean;
};

function Button({ asChild = false, className, variant, size, type, ...props }: ButtonProps) {
  const Component = asChild ? Slot.Root : "button";
  return <Component data-slot="button" type={asChild ? type : type ?? "button"} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export { Button, buttonVariants, type ButtonProps };

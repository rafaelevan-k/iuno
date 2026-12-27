import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex min-h-touch max-w-full shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md text-center text-sm font-strong transition-[color,background-color,border-color,box-shadow,scale] duration-(--duration-base) focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-ring active:not-disabled:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-55 aria-disabled:cursor-not-allowed aria-disabled:opacity-55 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:transition-transform [&_svg]:duration-(--duration-slow) hover:not-disabled:[&_svg]:scale-112",
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.55)] hover:not-disabled:bg-moon-halo hover:not-disabled:shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_8px_28px_-8px_rgba(247,226,173,0.55)]",
        secondary: "bg-secondary text-secondary-foreground shadow-lit hover:not-disabled:bg-iuno-blue/25",
        outline: "border border-border bg-transparent text-foreground hover:not-disabled:bg-accent",
        ghost: "bg-transparent text-muted-foreground hover:not-disabled:bg-accent hover:not-disabled:text-foreground",
        destructive: "bg-destructive/16 text-negative hover:not-disabled:bg-destructive/26",
        link: "bg-transparent text-iuno-blue-soft underline-offset-4 hover:not-disabled:underline",
      },
      size: { default: "px-4.5", lg: "min-h-13 px-6 text-base", icon: "size-touch p-0 [&_svg]:size-5" },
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

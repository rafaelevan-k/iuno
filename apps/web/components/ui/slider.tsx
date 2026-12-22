import { cn } from "@/lib/utils";

/** Needs an accessible name. Set aria-valuetext when the number alone says little. */
function Slider({ className, ...props }: Omit<React.ComponentProps<"input">, "type">) {
  return <input type="range" data-slot="slider" className={cn("m-0 h-touch w-full min-w-0 cursor-pointer accent-iuno-blue-soft scheme-dark", className)} {...props} />;
}

export { Slider };

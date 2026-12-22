import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Without these names, tailwind-merge reads `text-caption` as a text color and
// drops a real color that comes before it.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["micro", "caption", "label", "detail", "body", "lead", "title", "figure"],
      radius: ["pill"],
      shadow: ["card", "dialog", "toast", "glow"],
      "font-weight": ["strong"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

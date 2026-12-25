import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Without these names, tailwind-merge reads `text-section` as a text color and
// drops a real color that comes before it.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["tick", "section", "page", "hero"],
      radius: ["pill"],
      shadow: ["lit", "dialog", "toast", "note"],
      tracking: ["title", "hero"],
      "font-weight": ["strong"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

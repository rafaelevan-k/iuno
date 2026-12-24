import { Icon, type IconName } from "@/components/icons";
import { cn } from "@/lib/utils";

const TONES = {
  neutral: "bg-crater text-moon-muted-bright",
  default: "bg-iuno-blue/18 text-iuno-blue-soft",
  positive: "bg-positive/14 text-positive",
  warning: "bg-warning/14 text-warning",
  negative: "bg-negative/14 text-negative",
};

/** What kind of thing this is, at a glance. The text beside it says so too. */
export const IconDisc = ({ icon, tone, className }: { icon: IconName; /** As on a badge. */ tone?: keyof typeof TONES | null | undefined; className?: string }) => (
  <span aria-hidden="true" className={cn("grid size-11 shrink-0 place-items-center rounded-full shadow-lit [&_svg]:size-5", TONES[tone ?? "neutral"], className)}><Icon name={icon} /></span>
);

import { cn } from "@/lib/utils";
import { Button } from "./button";

type SegmentedProps<Value extends string> = {
  label: string;
  /** What each choice is called, in order. */
  options: Readonly<Record<Value, string>>;
  value: Value;
  onChange: (value: Value) => void;
};

/** One of a few choices that change what is shown right away. The mark slides to the chosen one. */
export function Segmented<Value extends string>({ label, options, value: chosen, onChange }: SegmentedProps<Value>) {
  return (
    <div role="group" aria-label={label} className="slide-mark -mx-1 flex max-w-full gap-1 overflow-x-auto px-1 [--mark:--alpha(var(--color-moon)/12%)] [scrollbar-width:none]">
      {(Object.keys(options) as Value[]).map((value) => <Button key={value} variant="ghost" aria-pressed={chosen === value} className={cn("px-3 font-medium xs:px-4", chosen === value && "bg-foreground/12 font-strong text-foreground")} onClick={() => onChange(value)}>{options[value]}</Button>)}
    </div>
  );
}

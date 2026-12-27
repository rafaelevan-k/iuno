import { useId } from "react";
import { RadioCard, RadioGroup } from "@/components/ui/radio-group";

export type Option = { value: string; title: string; about: React.ReactNode };

/** One question with the versions as its answers. */
export function VersionChoice({ question, hint, options, value, error, disabled, onChange }: {
  question: string;
  hint?: string;
  options: readonly Option[];
  value: string | null;
  error?: string | undefined;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ");
  return (
    <div className="grid gap-3">
      <div className="grid gap-1">
        <h3 id={id} className="m-0 text-base font-strong">{question}</h3>
        {hint && <p id={`${id}-hint`} className="m-0 max-w-[68ch] text-sm leading-relaxed text-muted-foreground">{hint}</p>}
        {error && <p id={`${id}-error`} role="alert" className="m-0 text-sm text-negative">{error}</p>}
      </div>
      <RadioGroup aria-labelledby={id} aria-describedby={describedBy || undefined} aria-invalid={error !== undefined} required value={value} onValueChange={onChange} disabled={disabled} className="gap-3 md:grid-cols-2">
        {options.map((option) => (
          <RadioCard key={option.value} id={`${id}-${option.value}`} value={option.value}>
            <strong className="font-strong">{option.title}</strong>
            <span className="leading-relaxed text-muted-foreground wrap-anywhere">{option.about}</span>
          </RadioCard>
        ))}
      </RadioGroup>
    </div>
  );
}

export const CHOOSE_FIRST = "Pilih salah satu dulu.";

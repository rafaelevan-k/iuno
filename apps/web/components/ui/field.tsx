import { useId } from "react";
import { cn } from "@/lib/utils";

type FieldProps = {
  /** Only for a control that something else on the page moves the focus to. */
  id?: string;
  label: string;
  /** Says so next to the label. Every other field is announced as required. */
  optional?: boolean;
  /** A short explanation, shown before the control so a phone's keyboard does not cover it. */
  hint?: React.ReactNode;
  error?: string | undefined;
  className?: string;
  /** Spread these on the control. */
  children: (control: { id: string; required: boolean; "aria-invalid": boolean; "aria-describedby": string | undefined }) => React.ReactNode;
};

/** Ties a label, help, and an error to one control. */
function Field({ id: givenId, label, optional = false, hint, error, className, children }: FieldProps) {
  const ownId = useId();
  const id = givenId ?? ownId;
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ");
  return (
    <div data-slot="field" className={cn("grid content-start gap-2", className)}>
      <div className="grid content-start gap-1">
        <label htmlFor={id} className="text-sm font-strong">{label}{optional && <span className="font-normal text-muted-foreground"> (opsional)</span>}</label>
        {hint && <p id={`${id}-hint`} className="m-0 text-xs leading-relaxed text-muted-foreground">{hint}</p>}
      </div>
      <div className="grid min-w-0 content-start gap-2">
        {children({ id, required: !optional, "aria-invalid": error !== undefined, "aria-describedby": describedBy || undefined })}
        {error && <p id={`${id}-error`} className="m-0 text-sm text-negative">{error}</p>}
      </div>
    </div>
  );
}

export { Field };

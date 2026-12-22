import { useId } from "react";
import { Select, SelectContent, SelectTrigger, SelectValue } from "@/components/ui/select";

/** A select with a small label above it, for filters. The children are its items. */
export function Choice({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: React.ReactNode }) {
  const id = useId();
  return (
    <div className="grid min-w-0 gap-1.5">
      <label htmlFor={id} className="text-xs text-muted-foreground">{label}</label>
      <Select value={value} onValueChange={onChange}><SelectTrigger id={id}><SelectValue /></SelectTrigger><SelectContent>{children}</SelectContent></Select>
    </div>
  );
}

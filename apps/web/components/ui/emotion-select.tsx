import type { Emotion } from "@iuno/contracts";
import { Field } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EMOTION_LABELS } from "@/lib/emotions";

const NONE = "none";

type EmotionSelectProps = { label: string; hint?: string; value: Emotion | null; onChange: (value: Emotion | null) => void; disabled: boolean };

/** What the user says they feel. Never filled in for them. */
export function EmotionSelect({ label, hint, value, onChange, disabled }: EmotionSelectProps) {
  return (
    <Field optional label={label} hint={hint}>
      {({ id, "aria-describedby": describedBy }) => (
        <Select value={value ?? NONE} onValueChange={(next) => onChange(next === NONE ? null : next as Emotion)} disabled={disabled}>
          <SelectTrigger id={id} aria-describedby={describedBy}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Tidak diisi</SelectItem>
            {Object.entries(EMOTION_LABELS).map(([emotion, name]) => <SelectItem key={emotion} value={emotion}>{name}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
    </Field>
  );
}

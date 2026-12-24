import type { ScenarioOptions } from "@iuno/contracts";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import type { ScenarioForm } from "./scenario-values";

type FieldName = keyof ScenarioForm;
const FIELDS: { name: FieldName; label: string; hint: string; unit: string; spokenUnit: string; /** Of the slider; the field takes anything in between. */ step: number }[] = [
  { name: "marketDropPercent", label: "Harga saham turun", hint: "Kelas aset lain ikut turun sebagian.", unit: "%", spokenUnit: "persen", step: 5 },
  { name: "rateChange", label: "Suku bunga berubah", hint: "Dalam poin persentase. Pakai minus kalau turun.", unit: "poin", spokenUnit: "poin persentase", step: 0.25 },
  { name: "incomeDropPercent", label: "Pemasukan yang hilang", hint: "100% berarti tidak ada pemasukan sama sekali.", unit: "%", spokenUnit: "persen", step: 5 },
  { name: "incomeDropMonths", label: "Lama pemasukan hilang", hint: "Hanya berlaku kalau ada pemasukan yang hilang.", unit: "bulan", spokenUnit: "bulan", step: 1 },
  { name: "contributionChangePercent", label: "Budget investasi berubah", hint: "Minus kalau berkurang. −100% berarti berhenti.", unit: "%", spokenUnit: "persen", step: 10 },
];

type ScenarioFieldsProps = {
  form: ScenarioForm;
  limits: ScenarioOptions["limits"];
  errors: Partial<Record<FieldName, string>>;
  onChange: (part: Partial<ScenarioForm>) => void;
};

export function ScenarioFields({ form, limits, errors, onChange }: ScenarioFieldsProps) {
  return (
    <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
      {FIELDS.map(({ name, label, hint, unit, spokenUnit, step }) => {
        const { minimum, maximum } = limits[name];
        const position = Number(form[name].replace(",", ".").replace(/^[−–]/, "-"));
        const value = Number.isNaN(position) ? 0 : Math.min(maximum, Math.max(minimum, position));
        return (
          <Field key={name} label={label} hint={hint} error={errors[name]}>
            {(control) => (
              <>
                <div className="relative">
                  {/* The number pad of an iPhone has no minus. */}
                  <Input {...control} inputMode={minimum < 0 ? "text" : name === "incomeDropMonths" ? "numeric" : "decimal"} autoComplete="off" className={cn("text-right tabular-nums", unit === "%" ? "pr-9" : "pr-16")} value={form[name]} onChange={(event) => onChange({ [name]: event.target.value })} />
                  <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">{unit}</span>
                </div>
                <Slider aria-label={`Geser ${label.toLowerCase()}`} min={minimum} max={maximum} step={step} value={value} aria-valuetext={`${form[name] || "0"} ${spokenUnit}`} onChange={(event) => onChange({ [name]: event.target.value.replace(".", ",") })} />
              </>
            )}
          </Field>
        );
      })}
    </div>
  );
}

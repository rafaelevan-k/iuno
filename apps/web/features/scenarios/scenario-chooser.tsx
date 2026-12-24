import type { ScenarioPreset } from "@iuno/contracts";
import { RadioCard, RadioGroup } from "@/components/ui/radio-group";
import { CUSTOM, type ScenarioChoice } from "./scenario-address";

export function ScenarioChooser({ presets, choice, onChoose }: { presets: readonly ScenarioPreset[]; choice: ScenarioChoice | null; onChoose: (choice: ScenarioChoice) => void }) {
  const options = [...presets, { id: CUSTOM, name: "Atur sendiri", description: "Gabungkan beberapa perubahan sekaligus, mulai dari pilihan terakhirmu." }] as const;
  return (
    <section aria-labelledby="scenario-choice" className="grid gap-4">
      <h2 id="scenario-choice" className="m-0 text-[clamp(1.5rem,1.3rem+1vw,2rem)] leading-tight font-semibold tracking-hero">Bagaimana kalau…</h2>
      <RadioGroup aria-labelledby="scenario-choice" value={choice ?? ""} onValueChange={(id) => onChoose(id as ScenarioChoice)} className="gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {options.map(({ id, name, description }) => (
          <RadioCard key={id} id={`scenario-${id}`} value={id} aria-describedby={`scenario-${id}-about`} aria-label={name}>
            <strong className="font-strong">{name}</strong>
            <span id={`scenario-${id}-about`} className="text-xs leading-relaxed text-muted-foreground">{description}</span>
          </RadioCard>
        ))}
      </RadioGroup>
    </section>
  );
}

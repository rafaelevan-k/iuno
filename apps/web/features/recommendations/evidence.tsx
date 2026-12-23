import type { Recommendation, RecommendationFact } from "@iuno/contracts";
import { DateTime } from "@/components/data/values";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { FACTS, formatFact } from "./fact-labels";

/** What a fact is about, or null when that is the user. */
export type Names = (fact: RecommendationFact) => string | null;

/** The names of everything that this recommendation mentions. */
export function namesIn({ candidates, purchases, alternatives, saving }: Recommendation): Names {
  const instruments = new Map([...candidates, ...purchases, ...alternatives, ...(saving?.instrument ? [{ instrument: saving.instrument }] : [])].map(({ instrument }) => [instrument.id, instrument.name]));
  return ({ instrumentId, subject }) => {
    if (instrumentId !== null) return instruments.get(instrumentId) ?? null;
    return subject !== null && subject in ASSET_CLASS_LABELS ? ASSET_CLASS_LABELS[subject as keyof typeof ASSET_CLASS_LABELS] : subject;
  };
}

function Fact({ fact, name }: { fact: RecommendationFact; name: string | null }) {
  const { label, how, source } = FACTS[fact.type];
  return (
    <li className="grid min-w-0 gap-1 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground first:border-t-0 first:pt-0">
      <p className="m-0 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-sm text-foreground">
        <span className="min-w-0 wrap-anywhere">{label}{name !== null && <span className="text-muted-foreground"> · {name}</span>}</span>
        <strong className="font-strong wrap-anywhere">{formatFact(fact)}</strong>
      </p>
      {how !== null && <p className="m-0">Rumus: {how} <span className="whitespace-nowrap">Versi {fact.formulaVersion}.</span></p>}
      <p className="m-0 wrap-anywhere">Sumber: {fact.source === null ? source : `harga dari ${fact.source}`} · <DateTime value={fact.asOf} /></p>
    </li>
  );
}

/** Opens to the numbers behind a claim. Shows nothing for a claim that rests on none. */
export function Evidence({ facts, names }: { facts: readonly RecommendationFact[]; names: Names }) {
  if (facts.length === 0) return null;
  return (
    <details className="group text-sm">
      <summary className="flex min-h-touch cursor-pointer items-center text-iuno-blue-soft underline-offset-4 hover:underline"><span className="group-open:hidden">Lihat {facts.length} angka di baliknya</span><span className="hidden group-open:inline">Tutup angkanya</span></summary>
      <ul className="m-0 mb-2 grid list-none gap-3 rounded-lg border border-border bg-white/2 p-4">
        {facts.map((fact) => <Fact key={fact.id} fact={fact} name={names(fact)} />)}
      </ul>
    </details>
  );
}

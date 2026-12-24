import type { ProcessCheck, ProcessScore } from "@iuno/contracts";
import { RisingMoon } from "@/components/data/moon";
import { CONFIDENCE_LABELS } from "@/components/data/status";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { CHECKS, describeScore, RESULTS } from "./review-texts";

/** How the decision was made. What it returned is shown somewhere else, on purpose. */
export function ProcessChecks({ checks, score }: { checks: readonly ProcessCheck[]; score: ProcessScore | null }) {
  return (
    <div className="grid gap-5">
      {score !== null && <div className="flex items-center gap-5 sm:gap-7"><RisingMoon share={score.met / score.assessed} className="m-1 size-16 sm:size-22" /><div className="grid min-w-0 gap-1"><p className="m-0 text-[2rem] leading-tight font-semibold tracking-hero">{CONFIDENCE_LABELS[score.level]}</p><p className="m-0 text-sm text-muted-foreground">{describeScore(score)}. Yang tidak berlaku atau belum bisa dinilai tidak dihitung.</p></div></div>}
      <ul aria-label="Pemeriksaan proses" className="m-0 grid list-none gap-0 p-0">
        {checks.map(({ check, result, text }) => {
          const { label, icon, tone } = RESULTS[result];
          return (
            <li key={check} className="grid gap-2 border-t border-border py-4 first:border-t-0 first:pt-0">
              <p className="m-0 flex flex-wrap items-center justify-between gap-x-4 gap-y-2"><strong className="text-sm font-strong">{CHECKS[check]}</strong><Badge variant={tone}><Icon name={icon} />{label}</Badge></p>
              <p className="m-0 text-sm leading-relaxed text-muted-foreground wrap-anywhere">{text}</p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

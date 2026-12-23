import { Icon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { STAGES, type Progress, type StageState } from "./progress";

const STATES: Record<StageState, { label: string; marker: string; text: string }> = {
  done: { label: "Selesai", marker: "border-positive/40 bg-positive/10 text-positive", text: "text-foreground" },
  running: { label: "Sedang berjalan", marker: "border-iuno-blue-soft text-iuno-blue-soft", text: "text-foreground" },
  waiting: { label: "Menunggu", marker: "border-border text-muted-foreground", text: "text-muted-foreground" },
  stopped: { label: "Berhenti di sini", marker: "border-negative/40 bg-negative/10 text-negative", text: "text-foreground" },
  skipped: { label: "Tidak dijalankan", marker: "border-border text-muted-foreground", text: "text-muted-foreground" },
};

function Marker({ state, number }: { state: StageState; number: number }) {
  return (
    <span aria-hidden="true" className={cn("grid size-8 shrink-0 place-items-center rounded-pill border text-xs font-strong tabular-nums", STATES[state].marker, state === "running" && "animate-pulse motion-reduce:animate-none")}>
      {state === "done" ? <Icon name="check" className="size-4" /> : state === "stopped" ? <Icon name="close" className="size-4" /> : number}
    </span>
  );
}

/** What was really done so far. There is no percentage, because nobody knows it. */
export function StageList({ stages }: Pick<Progress, "stages">) {
  return (
    <ol aria-label="Tahap analisis" className="m-0 grid list-none gap-5 rounded-xl border border-border bg-panel p-5 sm:p-6">
      {stages.map(({ stage, state }, index) => (
        <li key={stage} aria-current={state === "running" ? "step" : undefined} className="flex items-start gap-4">
          <Marker state={state} number={index + 1} />
          <div className={cn("grid min-w-0 flex-1 gap-0.5", STATES[state].text)}>
            <p className="m-0 flex flex-wrap items-baseline justify-between gap-x-4 text-sm"><strong className="font-strong">{STAGES[stage].label}</strong><span className="text-xs text-muted-foreground">{STATES[state].label}</span></p>
            <p className="m-0 text-xs leading-relaxed text-muted-foreground">{STAGES[stage].description}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

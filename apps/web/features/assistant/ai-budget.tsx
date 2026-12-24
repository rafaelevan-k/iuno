import type { AiUsage, AssistantOptions } from "@iuno/contracts";
import { useId } from "react";
import { Money } from "@/components/data/values";
import { Progress } from "@/components/ui/progress";
import { signOf } from "@/lib/format";

/** What a question costs, and what is left for more of them. */
export function AiBudget({ usage: { budget }, estimate }: { usage: AiUsage; estimate: AssistantOptions["estimate"] | undefined }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid min-w-0 gap-4 rounded-xl border border-border bg-panel p-4 text-sm leading-relaxed xs:p-5">
      <h2 id={id} className="m-0 font-display text-xl font-normal tracking-title">Budget AI bulan ini</h2>
      <Progress aria-labelledby={id} value={Number(budget.used)} max={Number(budget.limit) || 1} />
      <dl className="m-0 grid gap-2">
        <Row term="Terpakai"><Money value={budget.used} fractionDigits={0} /> dari <Money value={budget.limit} fractionDigits={0} /></Row>
        <Row term="Sisa"><Money value={budget.remaining} fractionDigits={0} /></Row>
        {estimate != null && <>
          <Row term={estimate.isMeasured ? "Rata-rata per pertanyaan" : "Perkiraan per pertanyaan"}><Money value={estimate.typical} fractionDigits={0} /></Row>
          <Row term="Paling mahal per pertanyaan"><Money value={estimate.maximum} fractionDigits={0} /></Row>
        </>}
      </dl>
      <p className="m-0 text-xs text-muted-foreground">Dipakai bersama penjelasan rekomendasi.{signOf(budget.uncertain) > 0 && <> <Money value={budget.uncertain} fractionDigits={0} /> di antaranya untuk permintaan yang masih berjalan atau biayanya belum diketahui.</>}</p>
    </section>
  );
}

const Row = ({ term, children }: { term: string; children: React.ReactNode }) => <div className="flex flex-wrap items-baseline justify-between gap-x-4"><dt className="text-muted-foreground">{term}</dt><dd className="m-0 font-strong">{children}</dd></div>;

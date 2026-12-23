import { RiskDimensionSchema, type RiskAssessment, type RiskDimension } from "@iuno/contracts";
import { useEffect, useRef } from "react";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DIMENSIONS } from "./dimensions";

const HIGHEST_RISK_LEVEL = 7;

export const REASSESSMENT_REASONS: Record<RiskAssessment["reassessmentReasons"][number], string> = {
  OLDER_THAN_12_MONTHS: "Penilaian ini sudah lebih dari 12 bulan.",
  BASELINE_CHANGED: "Kondisi keuanganmu berubah besar sejak penilaian ini.",
};

function explainLimit({ capacity, willingness }: RiskAssessment["scores"]) {
  if (capacity === willingness) return "Kemampuan finansial dan kemauanmu bernilai sama, jadi keduanya menentukan batas ini.";
  return capacity < willingness
    ? "Kemampuan finansialmu lebih rendah daripada kemauanmu, jadi nilai itu yang dipakai. Siap melihat nilai naik turun tidak membuat keuanganmu lebih kuat menanggung rugi."
    : "Kemauanmu lebih rendah daripada kemampuan finansialmu, jadi nilai itu yang dipakai. Mampu menanggung rugi tidak berarti kamu harus mengambil risiko itu.";
}

type RiskResultProps = {
  assessment: RiskAssessment;
  /** Moves the focus to the title, for when this replaces the questions. */
  focusTitle: boolean;
};

/** The scores as the API calculated them. */
export function RiskResult({ assessment, focusTitle }: RiskResultProps) {
  const { scores, riskLimitScore, maxInstrumentRiskLevel, effectiveFrom, reassessmentReasons } = assessment;
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (focusTitle) title.current?.focus(); }, [focusTitle]);
  const setsLimit = (dimension: RiskDimension) => (dimension === "capacity" || dimension === "willingness") && scores[dimension] === riskLimitScore;

  return (
    <div className="grid gap-6">
      {reassessmentReasons.length > 0 && (
        <p className="m-0 flex items-start gap-3 rounded-md border border-warning/30 bg-warning/5 px-4 py-3 text-sm leading-relaxed">
          <Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>{reassessmentReasons.map((reason) => REASSESSMENT_REASONS[reason]).join(" ")} Sebaiknya jawab lagi kuesionernya.</span>
        </p>
      )}

      <section aria-labelledby="risk-limit" className="grid gap-4 rounded-xl border border-border bg-panel p-5 sm:p-6">
        <h2 id="risk-limit" ref={title} tabIndex={-1} className="m-0 scroll-mt-32 font-display text-2xl font-normal tracking-title outline-none">Batas risikomu</h2>
        <p className="m-0"><strong className="font-display text-5xl font-normal tracking-display">{riskLimitScore}</strong> <span className="text-sm text-muted-foreground">dari 100</span></p>
        <p className="m-0 text-sm leading-relaxed">{explainLimit(scores)}</p>
        <p className="m-0 text-sm leading-relaxed text-muted-foreground">Dengan batas ini, instrumen yang cocok untukmu paling tinggi bertingkat risiko {maxInstrumentRiskLevel} dari {HIGHEST_RISK_LEVEL}. Dinilai {formatDate(effectiveFrom)}.</p>
      </section>

      <section aria-labelledby="risk-dimensions" className="grid gap-5 rounded-xl border border-border p-5 sm:p-6">
        <div className="grid gap-2">
          <h2 id="risk-dimensions" className="m-0 font-display text-2xl font-normal tracking-title">Lima hal yang dinilai</h2>
          <p className="m-0 text-sm leading-relaxed text-muted-foreground">Makin tinggi nilainya, makin besar ruang untuk risiko. Nilai rendah bukan kekurangan; artinya kamu lebih cocok dengan investasi yang lebih stabil.</p>
        </div>
        <ul className="m-0 grid list-none gap-5 p-0">
          {RiskDimensionSchema.options.map((dimension) => (
            <li key={dimension} className="grid gap-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h3 className="m-0 text-sm font-strong">{DIMENSIONS[dimension].label}</h3>
                {setsLimit(dimension) && <Badge>Menentukan batas</Badge>}
                <p className="m-0 ml-auto text-sm tabular-nums">{scores[dimension]} <span className="text-muted-foreground">dari 100</span></p>
              </div>
              {/* The number next to the label says the same. */}
              <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-pill bg-iuno-blue-soft/15">
                <div className={cn("h-full rounded-pill", setsLimit(dimension) ? "bg-iuno-blue-soft" : "bg-iuno-blue-soft/50")} style={{ width: `${scores[dimension]}%` }} />
              </div>
              <p className="m-0 text-xs leading-relaxed text-muted-foreground">{DIMENSIONS[dimension].meaning}</p>
            </li>
          ))}
        </ul>
        <p className="m-0 border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">Toleransi rugi, pengetahuan, dan jangka waktu tidak mengubah batas risiko. Cara menilainya adalah keputusan Iuno dan belum ditinjau ahli keuangan.</p>
      </section>
    </div>
  );
}

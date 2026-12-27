import type { CandidateScore, Recommendation, RecommendationCandidate } from "@iuno/contracts";
import Link from "next/link";
import { InstrumentMark } from "@/components/data/instrument-mark";
import { CONFIDENCE_LABELS } from "@/components/data/status";
import { Term } from "@/components/term";
import { Progress } from "@/components/ui/progress";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { formatDateTime, formatMoney, formatNumber, formatQuantity } from "@/lib/format";
import { Evidence, type Names } from "./evidence";
import { COMPONENTS, formatMeasure, KIND_LABELS, labelOf, SCORE_GAPS } from "./score-labels";

type Component = CandidateScore["components"][number];

const summaryStyle = "flex min-h-touch cursor-pointer items-center text-sm text-iuno-blue-soft underline-offset-4 hover:underline";

const NameOf = ({ instrument }: Pick<RecommendationCandidate, "instrument">) => (
  <div className="flex min-w-0 items-center gap-3">
    <InstrumentMark instrument={instrument} />
    <p className="m-0 min-w-0 leading-snug wrap-anywhere">
      <Link href={`/explore/${instrument.id}`} className="font-strong text-foreground underline-offset-4 [--touch-min:0] hover:underline">{instrument.name}</Link>
      <span className="block text-xs text-muted-foreground">{ASSET_CLASS_LABELS[instrument.assetClass]}</span>
    </p>
  </div>
);

/** At the moment of the recommendation, like everything on this page. */
function Terms({ terms: { minimumPurchase, lotSize, price } }: Pick<RecommendationCandidate, "terms">) {
  return (
    <p className="m-0 text-xs leading-relaxed text-muted-foreground">
      Pembelian terkecil {minimumPurchase === null ? "belum diketahui" : formatMoney(minimumPurchase)}, kelipatan {lotSize === null ? "belum diketahui" : `${formatQuantity(lotSize)} unit`}.{" "}
      {price === null ? "Harga belum ada." : `Harga ${formatMoney(price.unitPrice, { fractionDigits: 8 })} per ${formatDateTime(price.asOf)}.`}
    </p>
  );
}

function ComponentScore({ component: { component, weight, score, measures }, facts, names }: { component: Component; facts: Recommendation["facts"]; names: Names }) {
  const { label, about } = COMPONENTS[component];
  const used = measures.flatMap(({ factId }) => factId ?? []);
  return (
    <li className="grid gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        <span className="text-sm">{label} <span className="text-xs text-muted-foreground">(bobot {formatNumber(String(weight))}%)</span></span>
        <strong className="text-sm font-strong">{score === null ? "Tidak ada data" : `${formatNumber(score)} dari 100`}</strong>
      </div>
      {score !== null && <Progress aria-hidden="true" value={Number(score)} />}
      <p className="m-0 text-xs text-muted-foreground">{about}</p>
      <ul className="m-0 grid list-none gap-1 p-0 text-xs leading-relaxed text-muted-foreground">
        {measures.map(({ measure, value, score: points, gap }) => (
          <li key={measure} className="flex flex-wrap justify-between gap-x-4">
            <span>{labelOf(measure)}: {value === null ? gap === null ? "tidak ada data" : SCORE_GAPS[gap] : formatMeasure(measure, value)}</span>
            <span>{points === null ? "tanpa poin" : `${formatNumber(points)} poin`}</span>
          </li>
        ))}
      </ul>
      <Evidence facts={facts.filter(({ id }) => used.includes(id))} names={names} />
    </li>
  );
}

function ScoredCandidate({ candidate, score, peers, facts, names }: { candidate: RecommendationCandidate; score: CandidateScore; peers: number; facts: Recommendation["facts"]; names: Names }) {
  return (
    <li className="grid gap-1 border-t border-border pt-4 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1">
        <NameOf instrument={candidate.instrument} />
        <p className="m-0 grid gap-0.5 text-sm sm:text-right">
          <strong className="text-lg font-strong">{formatNumber(score.total)} dari 100</strong>
          <span className="text-xs text-muted-foreground">{peers === 1 ? `Satu-satunya ${KIND_LABELS[score.kind]} yang lolos` : `Peringkat ${score.rank} dari ${peers} ${KIND_LABELS[score.kind]}`}</span>
          <span className="text-xs text-muted-foreground">Data {formatNumber(score.completeness)}% lengkap, keyakinan {CONFIDENCE_LABELS[score.confidence].toLowerCase()}</span>
        </p>
      </div>
      <Terms terms={candidate.terms} />
      <details>
        <summary className={summaryStyle}>Rincian skor {candidate.instrument.name}</summary>
        <ul className="m-0 mt-2 grid list-none gap-6 p-0">{score.components.map((component) => <ComponentScore key={component.component} component={component} facts={facts} names={names} />)}</ul>
      </details>
    </li>
  );
}

/** Everything that was judged: what was let through with its score, and what was not with every reason. */
export function Candidates({ recommendation: { action, candidates, facts }, names }: { recommendation: Recommendation; names: Names }) {
  const scored = candidates.flatMap((candidate) => candidate.score === null ? [] : [{ candidate, score: candidate.score }])
    .sort((left, right) => left.score.kind.localeCompare(right.score.kind) || left.score.rank - right.score.rank);
  const rejected = candidates.filter(({ eligible }) => !eligible);
  if (candidates.length === 0) return <p className="m-0 text-sm leading-relaxed text-muted-foreground">Belum ada instrumen di katalog yang bisa diperiksa.</p>;
  return (
    <>
      {scored.length === 0 ? <p className="m-0 text-sm leading-relaxed">Tidak ada kandidat yang lolos semua batasmu.</p> : (
        <div className="grid gap-4">
          <p className="m-0 text-sm leading-relaxed text-muted-foreground"><Term id="candidate-score">Skor</Term> hanya bisa dibandingkan dengan jenis yang sama, dan bukan perkiraan hasil investasi.</p>
          <ul aria-label="Kandidat yang lolos" className="m-0 grid list-none gap-4 p-0">
            {scored.map(({ candidate, score }) => <ScoredCandidate key={candidate.instrument.id} candidate={candidate} score={score} peers={scored.filter((other) => other.score.kind === score.kind).length} facts={facts} names={names} />)}
          </ul>
        </div>
      )}
      {rejected.length > 0 && (
        // Without enough data, what is missing is the only way forward.
        <details open={action === "INSUFFICIENT_DATA"} className="border-t border-border pt-2">
          <summary className={summaryStyle}>{rejected.length} kandidat tidak lolos</summary>
          <ul aria-label="Kandidat yang tidak lolos" className="m-0 mt-2 grid list-none gap-4 p-0">
            {rejected.map(({ instrument, terms, reasons }) => (
              <li key={instrument.id} className="grid gap-1">
                <NameOf instrument={instrument} />
                <Terms terms={terms} />
                <ul className="m-0 grid gap-1 pl-5 text-sm leading-relaxed text-muted-foreground">{reasons.map(({ code, text }) => <li key={`${code} ${text}`} className="wrap-anywhere">{text}</li>)}</ul>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

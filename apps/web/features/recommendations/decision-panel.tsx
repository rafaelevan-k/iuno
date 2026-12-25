import type { Recommendation, RecommendationDecision, RecommendedPurchase } from "@iuno/contracts";
import Link from "next/link";
import { useState } from "react";
import { DateTime, Money } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { ErrorState } from "@/components/states/page-states";
import { Badge } from "@/components/ui/badge";
import { announce } from "@/components/saved-outcome";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { TransactionDialog } from "@/features/portfolio/transaction-dialog";
import { TYPE_LABELS } from "@/features/portfolio/transaction-types";
import { describeApiError } from "@/lib/api/errors";
import { EMOTION_LABELS } from "@/lib/emotions";
import { formatDate } from "@/lib/format";
import { useInstruments } from "@/lib/queries/instruments";
import { useTransactionsFollowing } from "@/lib/queries/portfolio";
import { useDecisions } from "@/lib/queries/recommendations";
import { useFocusAfterRender } from "@/lib/use-focus-after-render";
import { DecisionForm, FIRST_CHOICE } from "./decision-form";
import { DECISIONS } from "./decision-texts";
import { amountOf } from "./purchase-amounts";

const CURRENT = "current-decision";
const CHANGE = "change-decision";

/** Records what the user decides about a recommendation, and what they decided before. */
export function DecisionPanel({ recommendation, stale }: { recommendation: Recommendation; stale: string | null }) {
  const { data: decisions, error, isFetching, refetch } = useDecisions(recommendation.id);
  const [changing, setChanging] = useState(false);
  const focus = useFocusAfterRender();
  if (decisions === undefined) {
    return error
      ? <ErrorState as="h3" title="Keputusanmu belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />
      : <div role="status" aria-busy="true"><span className="sr-only">Memuat keputusanmu…</span><Skeleton className="h-28 rounded-md" /></div>;
  }

  const [current, ...earlier] = decisions;
  const isOpen = current === undefined || changing;
  return (
    <>
      {isOpen && <p className="m-0 text-sm leading-relaxed text-muted-foreground">Baca alasan dan risikonya dulu. Keputusan yang tersimpan tidak bisa diubah atau dihapus; kalau berubah pikiran, catat yang baru.</p>}
      {current && !changing && (
        <div id={CURRENT} tabIndex={-1} className="grid gap-5 rounded-md outline-none">
          <DecisionFacts decision={current} />
          <Button id={CHANGE} variant="secondary" className="justify-self-start" onClick={() => { setChanging(true); focus(() => document.getElementById(FIRST_CHOICE)); }}>Ubah keputusan</Button>
        </div>
      )}
      {isOpen && (
        <DecisionForm
          recommendation={recommendation}
          stale={stale}
          onSaved={() => { setChanging(false); toast.success("Keputusan tercatat"); focus(() => document.getElementById(CURRENT)); }}
          onCancel={current && (() => { setChanging(false); focus(() => document.getElementById(CHANGE)); })}
        />
      )}
      {current && !changing && <Purchases recommendation={recommendation} decision={current} />}
      {(changing ? decisions : earlier).length > 0 && (
        <div className="grid gap-3 border-t border-border pt-5">
          <h3 className="m-0 text-sm font-strong">Keputusan sebelumnya</h3>
          <ol aria-label="Keputusan sebelumnya" className="m-0 grid list-none gap-4 p-0">
            {(changing ? decisions : earlier).map((decision) => <li key={decision.id} className="border-l-2 border-border pl-4"><DecisionFacts decision={decision} /></li>)}
          </ol>
        </div>
      )}
    </>
  );
}

function DecisionFacts({ decision: { decision, actualAmount, reason, emotion, reviewOn, decidedAt } }: { decision: RecommendationDecision }) {
  const { done, icon, tone } = DECISIONS[decision];
  return (
    <div className="grid gap-2">
      <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1"><Badge variant={tone}><Icon name={icon} />{done}</Badge><DateTime value={decidedAt} className="text-xs text-muted-foreground" /></p>
      {actualAmount !== null && <p className="m-0 text-sm">Nominal <Money value={actualAmount} /></p>}
      {reviewOn !== null && <p className="m-0 text-sm">Lihat lagi pada {formatDate(reviewOn)}</p>}
      {reason !== null && <p className="m-0 text-sm leading-relaxed whitespace-pre-line wrap-anywhere">{reason}</p>}
      {emotion !== null && <p className="m-0 text-xs text-muted-foreground">Perasaanmu: {EMOTION_LABELS[emotion]}</p>}
    </div>
  );
}

/** Offers to write down what was bought. Nothing is saved until the user does so in the form. */
function Purchases({ recommendation: { id, request, purchases }, decision }: { recommendation: Recommendation; decision: RecommendationDecision }) {
  const following = useTransactionsFollowing(id);
  const instruments = useInstruments();
  const [recording, setRecording] = useState<RecommendedPurchase | null>(null);
  const offered = decision.decision === "accept" ? purchases : [];
  const recorded = following.data ?? [];
  if (offered.length === 0 && recorded.length === 0) return null;

  return (
    <div className="grid gap-4 border-t border-border pt-5">
      <h3 className="m-0 text-sm font-strong">Transaksimu</h3>
      {offered.length > 0 && <p className="m-0 text-sm leading-relaxed text-muted-foreground">Setelah pembeliannya berjalan, catat di sini supaya portofoliomu ikut berubah. Tidak ada yang tercatat otomatis.</p>}
      {following.isError && <p className="m-0 text-sm leading-relaxed text-warning">Transaksi yang sudah tercatat belum dapat dimuat. Periksa dulu di <Link href="/portfolio?tab=transactions" className="text-iuno-blue-soft underline underline-offset-4">Portofolio</Link> supaya tidak tercatat dua kali.</p>}
      {recorded.length > 0 && (
        <ul aria-label="Transaksi yang mengikuti rekomendasi ini" className="m-0 grid list-none gap-0 p-0">
          {recorded.map(({ id, type, instrument, grossAmount, occurredAt }) => (
            <li key={id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-border py-3 text-sm first:border-t-0 first:pt-0">
              <span className="grid min-w-0 gap-0.5"><span className="wrap-anywhere">{instrument?.name ?? TYPE_LABELS[type]}</span><span className="text-xs text-muted-foreground">{TYPE_LABELS[type]}, <DateTime value={occurredAt} /></span></span>
              <Money value={grossAmount} />
            </li>
          ))}
        </ul>
      )}
      {offered.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {offered.map((purchase) => {
            const again = recorded.some(({ instrument }) => instrument?.id === purchase.instrument.id);
            return <Button key={purchase.instrument.id} variant={again ? "outline" : "secondary"} className="h-auto min-h-touch max-w-full whitespace-normal" onClick={() => setRecording(purchase)}><Icon name="plus" />{again ? "Catat lagi" : "Catat pembelian"} {purchase.instrument.name}</Button>;
          })}
        </div>
      )}
      {recording && (
        <TransactionDialog
          editing={null}
          instruments={instruments.data}
          initialGoalId={request.goal?.id}
          follows={{ recommendationId: id, instrument: recording.instrument, amount: amountOf(recording, purchases, decision.actualAmount) }}
          onClose={() => setRecording(null)}
          onSaved={(outcome) => { setRecording(null); announce(outcome); }}
        />
      )}
    </div>
  );
}

import type { RecommendationListItem } from "@iuno/contracts";
import Link from "next/link";
import { Figure } from "@/components/data/figure";
import { CONFIDENCE_LABELS } from "@/components/data/status";
import { DateTime } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { EmptyState } from "@/components/states/page-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ACTIONS } from "@/features/recommendations/actions";
import { DECISIONS } from "@/features/recommendations/decision-texts";
import { PriceAge } from "@/features/recommendations/price-age";
import { HISTORY_PAGE, recommendationPage, REQUEST_PAGE } from "@/features/recommendations/request-address";
import { formatAge, formatDate, todayInJakarta } from "@/lib/format";
import { useAmountsHidden } from "@/lib/hidden-amounts";
import { useDecisions, useLatestRecommendation } from "@/lib/queries/recommendations";
import { Amount } from "./amount";
import { Loading, Section } from "./section";

/** Left out while it is not known: the recommendation itself matters more. */
function LastDecision({ recommendationId }: { recommendationId: string }) {
  const decisions = useDecisions(recommendationId).data;
  if (decisions === undefined) return null;
  const last = decisions[0];
  if (last === undefined) return <p className="m-0 text-sm text-muted-foreground">Kamu belum mencatat keputusan.</p>;
  const { done, icon, tone } = DECISIONS[last.decision];
  return (
    <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
      <Badge variant={tone}><Icon name={icon} />{done}</Badge>
      {last.reviewOn === null ? formatDate(last.decidedAt) : last.reviewOn <= todayInJakarta() ? <span className="text-warning">Waktunya ditinjau lagi sejak {formatDate(last.reviewOn)}</span> : `Tinjau lagi ${formatDate(last.reviewOn)}`}
    </p>
  );
}

function RecommendationCard({ item }: { item: RecommendationListItem }) {
  // The summary names the amount.
  const hidden = useAmountsHidden();
  const { label, icon, tone, meaning } = ACTIONS[item.action];
  return (
    <article className="grid gap-6 rounded-2xl bg-card p-5 shadow-lit sm:p-8 xl:grid-cols-[minmax(0,1fr)_280px] xl:gap-12">
      <div className="grid content-start gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2"><Badge variant={tone}><Icon name={icon} />{label}</Badge><span className="text-xs text-muted-foreground">{formatAge(item.createdAt)}, <DateTime value={item.createdAt} /></span></div>
        <h3 className="m-0 mt-1 text-page font-strong tracking-title text-balance wrap-anywhere">{hidden ? meaning : item.summary}</h3>
        {!hidden && <p className="m-0 max-w-[62ch] text-sm text-muted-foreground">{meaning}</p>}
        <p className="m-0 text-sm text-muted-foreground"><PriceAge item={item} /></p>
        <LastDecision recommendationId={item.id} />
        <Button asChild variant="secondary" className="mt-3 justify-self-start"><Link href={recommendationPage(item.id)}>Buka rekomendasi</Link></Button>
      </div>
      <dl className="m-0 grid content-center gap-5 border-t border-border pt-6 2xs:grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 xl:border-t-0 xl:border-l xl:pt-0 xl:pl-12">
        <Figure term="Untuk">{item.goal === null ? "Semua tujuan aktif" : item.goal.name}</Figure>
        <Figure term="Diajukan"><Amount value={item.amount} /></Figure>
        <Figure term="Sisa kas"><Amount value={item.remainingCash} /></Figure>
        <Figure term="Keyakinan">{CONFIDENCE_LABELS[item.confidence]}</Figure>
      </dl>
    </article>
  );
}

export function LatestRecommendation() {
  const query = useLatestRecommendation();
  return (
    <Section id="dashboard-recommendation" title="Rekomendasi terakhir" link={{ href: HISTORY_PAGE, label: "Lihat riwayat" }}>
      <Loading query={query} what="Rekomendasi" className="h-80">
        {(item) => item === null
          ? <EmptyState icon="spark" title="Belum ada rekomendasi" description="Isi nominal dan tujuannya, lalu Iuno memeriksa pilihan yang ada di katalogmu." action={<Button asChild variant="secondary"><Link href={REQUEST_PAGE}>Minta yang pertama</Link></Button>} className="rounded-2xl bg-card shadow-lit" />
          : <RecommendationCard item={item} />}
      </Loading>
    </Section>
  );
}

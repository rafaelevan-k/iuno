"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { ErrorState } from "@/components/states/page-states";
import { describeApiError } from "@/lib/api/errors";
import { useFinancialBaseline } from "@/lib/queries/financial-baseline";
import { useGoals } from "@/lib/queries/goals";
import { useInstruments } from "@/lib/queries/instruments";
import { useOnboarding } from "@/lib/queries/onboarding";
import { useRiskAssessment } from "@/lib/queries/risk-profile";
import { findMissingParts, MissingProfile } from "./missing-profile";
import { readRequestStart, requestAddress, requestStatusPage } from "./request-address";
import { RequestForm } from "./request-form";

export default function RequestPage() {
  return (
    <div className="grid gap-8">
      <header className="grid gap-3">
        <h1 className="m-0 font-display text-[clamp(32px,4vw,48px)] leading-tight font-normal tracking-display">Minta rekomendasi</h1>
        <p className="m-0 max-w-[640px] text-sm leading-relaxed text-muted-foreground">Sebutkan uangnya, dan Iuno menilai instrumen di katalog terhadap tujuan, risiko, dan batasmu. Hasilnya menjelaskan apa yang masuk akal, termasuk kalau sebaiknya belum membeli.</p>
      </header>
      <Content />
    </div>
  );
}

function Content() {
  const router = useRouter();
  const [start] = useState(readRequestStart(useSearchParams()));
  const onboarding = useOnboarding();
  const assessment = useRiskAssessment();
  const baseline = useFinancialBaseline();
  const goals = useGoals();
  const instruments = useInstruments();
  // Someone who was filling in the form keeps it when something goes missing meanwhile.
  const [opened, setOpened] = useState(false);

  const needed = [onboarding, assessment, baseline, goals];
  const failed = needed.find(({ data, error }) => data === undefined && error !== null);
  if (failed) return <ErrorState title="Formulir belum dapat dimuat" description={describeApiError(failed.error)} retrying={needed.some(({ isFetching }) => isFetching)} onRetry={() => { for (const query of needed) if (query.data === undefined) void query.refetch(); }} />;
  // The catalog is only needed to choose from, so the form opens without it when it fails.
  if (onboarding.data === undefined || assessment.data === undefined || baseline.data === undefined || goals.data === undefined || (instruments.data === undefined && !instruments.isError)) return <ContentSkeleton shape="overview" />;

  const address = requestAddress(start);
  const missing = findMissingParts(onboarding.data, assessment.data);
  if (baseline.data === null || assessment.data === null || (missing.length > 0 && !opened)) return <MissingProfile parts={missing} back={address} />;
  if (!opened) setOpened(true);
  return (
    <RequestForm
      start={start}
      goals={goals.data}
      baseline={baseline.data}
      assessment={assessment.data}
      instruments={instruments.data}
      missing={missing}
      address={address}
      onAccepted={(job) => router.push(requestStatusPage(job.id))}
    />
  );
}

import Link from "next/link";
import { EmptyState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { StepActions } from "@/components/ui/step-actions";
import { HOME } from "@/lib/auth/redirect";

type UpcomingStepProps = {
  pending: boolean;
  error: string | null;
  onBack: (() => void) | undefined;
  onNext: (() => void) | undefined;
};

/** Says so when a step has no form yet, instead of showing one that saves nothing. */
export function UpcomingStep({ pending, error, onBack, onNext }: UpcomingStepProps) {
  return (
    <>
      <EmptyState
        as="h2"
        icon="clock"
        className="rounded-xl border border-border bg-panel"
        title="Formulir langkah ini belum tersedia"
        description="Kemajuanmu sudah tersimpan. Sementara ini kamu bisa memakai Dashboard dan Portofolio, lalu melanjutkan dari langkah ini setelah formulirnya ada."
      />
      <StepActions pending={pending} error={error} onBack={onBack}>
        <Button asChild variant={onNext ? "secondary" : "primary"}><Link href={HOME}>Buka Dashboard</Link></Button>
        {onNext && <Button disabled={pending} onClick={onNext}>{pending ? "Menyimpan…" : "Lanjutkan"}</Button>}
      </StepActions>
    </>
  );
}

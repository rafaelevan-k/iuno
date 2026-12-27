import type { SystemHealth } from "@iuno/contracts";
import Link from "next/link";
import { Figure } from "@/components/data/figure";
import { DateTime, Money } from "@/components/data/values";
import { Progress } from "@/components/ui/progress";
import { SYNC_PAGE } from "@/features/sync/sync-address";
import { NO_VALUE } from "@/lib/format";
import { useIsPendingKnown, type Pending } from "@/lib/offline/pending";
import { AI_SETTINGS_PAGE } from "@/lib/settings-address";
import { Figures, HealthSection, type Verdict } from "./health-section";
import { reasonForAiFailure } from "./job-words";
import { LINK } from "./problems";

type Part = { verdict: Verdict; knownAt?: string | undefined };
const sum = (failures: readonly { count: number }[]) => failures.reduce((total, { count }) => total + count, 0);

/** What waits on this device, and what the server could not take. `health` is undefined when only the device could be asked. */
export function SyncHealth({ health, pending, ...part }: Part & { health: SystemHealth["sync"] | undefined; pending: readonly Pending[] }) {
  const isKnown = useIsPendingKnown();
  const onDevice = (status: Pending["status"]) => isKnown ? pending.filter((item) => item.status === status).length : NO_VALUE;
  return (
    <HealthSection title="Sinkronisasi" {...part}>
      <Figures>
        <Figure term="Menunggu di perangkat ini">{onDevice("waiting")}</Figure>
        <Figure term="Ditolak di perangkat ini">{onDevice("failed")}</Figure>
        <Figure term="Bentrok di server">{health?.conflictCount ?? NO_VALUE}</Figure>
        <Figure term="Pernah ditolak server">{health ? sum(health.rejected) : NO_VALUE}</Figure>
      </Figures>
      {health === undefined && <p className="m-0 text-muted-foreground">Yang ada di server belum bisa dicek. Perubahan di perangkat ini tetap aman dan dikirim begitu tersambung.</p>}
      {health && health.oldestConflictAt !== null && <p className="m-0 text-muted-foreground">Bentrokan tertua dari <DateTime value={health.oldestConflictAt} />.</p>}
      {health && health.rejected.length > 0 && <p className="m-0 max-w-[62ch] text-muted-foreground">Penolakan terakhir <DateTime value={health.rejected[0]!.latestAt} />. Perubahan yang ditolak tidak mengubah datamu di server. Kodenya: {health.rejected.map(({ code, count }) => `${code} (${count})`).join(", ")}.</p>}
      <Link href={SYNC_PAGE} className={`${LINK} justify-self-start`}>Buka Sinkronisasi</Link>
    </HealthSection>
  );
}

/** Whether a model can be asked, and what it cost this month. */
export function AiHealth({ health: { obstacle, model, budget, failures }, ...part }: Part & { health: SystemHealth["ai"] }) {
  return (
    <HealthSection title="AI" {...part}>
      {(obstacle === "turned_off" || obstacle === "no_consent") && <p className="m-0 max-w-[62ch]">{obstacle === "turned_off" ? "AI sedang kamu matikan" : "Kamu belum mengizinkan AI memproses datamu"}, jadi tidak ada yang dikirim ke penyedianya. Rekomendasi tetap dihitung oleh Iuno.</p>}
      <div className="grid max-w-[420px] gap-2">
        <p className="m-0">Terpakai bulan ini <Money value={budget.used} fractionDigits={0} className="font-strong" /> dari <Money value={budget.limit} fractionDigits={0} /></p>
        <Progress aria-label="Budget AI yang terpakai bulan ini" value={Math.min(Number(budget.used), Number(budget.limit))} max={Math.max(Number(budget.limit), 1)} />
      </div>
      <p className="m-0 max-w-[62ch] text-muted-foreground">Modelnya {model.name} dari {model.provider.name}. {failures.length === 0 ? "Tidak ada permintaan yang gagal dalam 7 hari terakhir." : <>Dalam 7 hari terakhir {sum(failures)} permintaan gagal: {failures.map(({ code, count }) => `${count} karena ${reasonForAiFailure(code)}`).join(", ")}.</>}</p>
      <Link href={AI_SETTINGS_PAGE} className={`${LINK} justify-self-start`}>Buka pengaturan AI</Link>
    </HealthSection>
  );
}

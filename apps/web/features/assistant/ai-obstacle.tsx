import type { AiObstacle as Obstacle, AiUsage } from "@iuno/contracts";
import Link from "next/link";
import { useId } from "react";
import { Money } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { LegalText } from "@/components/legal-text";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { describeApiError } from "@/lib/api/errors";
import type { LegalDocument } from "@/lib/legal-documents";
import { showsItself, useRecordConsent } from "@/lib/queries/ai";
import { useConsents } from "@/lib/queries/onboarding";
import { useSaveSettings, useSettings } from "@/lib/queries/settings";
import { AI_SETTINGS_PAGE } from "@/lib/settings-address";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";

type ObstacleProps = { usage: AiUsage; privacyNotice: LegalDocument; /** AI can be asked from now on. */ onSolved: () => void };

/** What keeps AI from being asked, and how to change that. Shows nothing when nothing does. */
export function AiObstacle(props: ObstacleProps) {
  const { obstacle, budget } = props.usage;
  switch (obstacle) {
    case null: return null;
    case "no_consent": return <MissingConsent {...props} />;
    case "turned_off": return <TurnedOff onSolved={props.onSolved} />;
    case "budget_used_up": return <Notice title="Budget AI bulan ini habis">Sisanya <Money value={budget.remaining} fractionDigits={0} /> dari <Money value={budget.limit} fractionDigits={0} />, kurang untuk satu pertanyaan lagi. Budget dihitung ulang mulai tanggal 1 bulan depan, atau <Link href={AI_SETTINGS_PAGE} className="text-iuno-blue-soft underline-offset-4 hover:underline">naikkan budgetnya di pengaturan</Link>. Percakapan sebelumnya tetap bisa dibaca.</Notice>;
    default: return <Notice title="Assistant belum bisa menjawab">{SERVER_PROBLEMS[obstacle]}</Notice>;
  }
}

/** Only whoever runs the server can solve these. */
const SERVER_PROBLEMS: Record<Exclude<Obstacle, "no_consent" | "turned_off" | "budget_used_up">, string> = {
  not_configured: "Belum ada API key penyedia AI di server. Isi OPENAI_API_KEY atau key penyedia lain di berkas .env, lalu nyalakan ulang API-nya.",
  no_price: "Harga model yang dipakai belum diisi, jadi budgetmu tidak bisa dijaga. Isi AI_COMPATIBLE_INPUT_PRICE dan AI_COMPATIBLE_OUTPUT_PRICE di berkas .env, lalu nyalakan ulang API-nya.",
  not_evaluated: "Model yang dipakai belum lolos evaluasi Iuno. Jalankan pnpm ai:eval:live di server dulu, supaya jawabannya bisa dipercaya.",
};

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid min-w-0 gap-3 rounded-xl bg-warning/10 p-4 text-sm leading-relaxed xs:p-5">
      <h2 id={id} data-ai-obstacle tabIndex={-1} className="m-0 flex scroll-my-32 items-start gap-3 text-base font-strong outline-none"><Icon name="info" className="mt-0.5 size-5 shrink-0 text-warning" />{title}</h2>
      <div className="grid justify-items-start gap-3">{children}</div>
    </section>
  );
}

const Failure = ({ error }: { error: Error | null }) => error && <p role="alert" className="m-0 text-negative">{describeApiError(error)}</p>;

function MissingConsent({ privacyNotice, onSolved }: ObstacleProps) {
  const { data, error, isFetching, refetch } = useConsents();
  const record = useRecordConsent();
  const title = "Izinkan AI menjawab pertanyaanmu";
  if (data === undefined) {
    return <Notice title={title}>{error === null ? <p role="status" className="m-0">Memuat persetujuan…</p> : <><Failure error={error} /><Button variant="secondary" disabled={isFetching} onClick={() => void refetch()}>Coba lagi</Button></>}</Notice>;
  }
  const { aiProvider: { id, name, notice }, documentVersions } = data;
  return (
    <Notice title={title}>
      <p className="m-0">Assistant memakai AI dari {name}. Saat kamu bertanya, Iuno mengirim pertanyaanmu dan data yang kamu nyalakan di halaman ini, termasuk nominal dan nama tujuanmu. Nama akun, email, dan transaksi satu per satu tidak ikut.</p>
      <p className="m-0">Izin ini juga berlaku untuk penjelasan rekomendasi. Kamu bisa mencabutnya kapan saja di halaman ini, dan setelah itu tidak ada lagi yang dikirim.</p>
      {notice !== null && <p className="m-0 flex items-start gap-3"><Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warning" />{notice}</p>}
      {/* Never record consent to a text that this page does not show. */}
      {privacyNotice.version === documentVersions.ai_processing ? <>
        <details className="group w-full min-w-0">
          <summary className="flex min-h-touch cursor-pointer items-center text-iuno-blue-soft underline-offset-4 hover:underline">Baca pemberitahuan privasi versi {privacyNotice.version}</summary>
          <LegalText label="Isi pemberitahuan privasi">{privacyNotice.content}</LegalText>
        </details>
        <Failure error={record.error} />
        <OnlineButton disabled={record.isPending} onClick={() => void record.mutateAsync({ type: "ai_processing", provider: id, granted: true, documentVersion: documentVersions.ai_processing }).then(onSolved, showsItself)}>{record.isPending ? "Menyimpan…" : `Izinkan pemrosesan oleh ${name}`}</OnlineButton>
      </> : <>
        <p className="m-0">Pemberitahuan privasinya sudah diperbarui. Muat ulang halaman ini untuk membaca versi yang berlaku.</p>
        <Button variant="secondary" onClick={() => window.location.reload()}>Muat ulang</Button>
      </>}
    </Notice>
  );
}

function TurnedOff({ onSolved }: Pick<ObstacleProps, "onSolved">) {
  const { data: settings, error, isFetching, refetch } = useSettings();
  const turnOn = useSaveSettings();
  const keyFor = useIdempotencyKey();
  return (
    <Notice title="AI sedang kamu matikan">
      <p className="m-0">Selama mati, tidak ada data yang dikirim ke AI. Assistant dan kalimat penjelasan rekomendasi membutuhkannya.</p>
      <Failure error={turnOn.error ?? (settings === undefined ? error : null)} />
      {settings === undefined && error !== null
        ? <Button variant="secondary" disabled={isFetching} onClick={() => void refetch()}>Coba lagi</Button>
        : <OnlineButton disabled={settings === undefined || turnOn.isPending} onClick={() => { if (settings) void turnOn.mutateAsync({ settings, changes: { aiEnabled: true }, idempotencyKey: keyFor({ turnOn: settings.version }) }).then(onSolved, showsItself); }}>{turnOn.isPending ? "Menyalakan…" : "Nyalakan AI"}</OnlineButton>}
    </Notice>
  );
}

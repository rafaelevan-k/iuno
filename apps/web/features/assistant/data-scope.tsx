import type { AssistantDataKind, AssistantOptions, AssistantSent, ConsentList } from "@iuno/contracts";
import Link from "next/link";
import { useId } from "react";
import { Icon } from "@/components/icons";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { describeApiError } from "@/lib/api/errors";
import { showsItself, useRecordConsent } from "@/lib/queries/ai";
import { useConsents } from "@/lib/queries/onboarding";
import { useFocusAfterRender } from "@/lib/use-focus-after-render";
import { SCOPE } from "./composer";
import { ALL_KINDS, DATA_KINDS } from "./data-kinds";

type DataScopeProps = {
  options: AssistantOptions | undefined;
  error: Error | null;
  retrying: boolean;
  onRetry: () => void;
  kinds: readonly AssistantDataKind[];
  onToggle: (kind: AssistantDataKind, isOn: boolean) => void;
  /** What the newest question took along; null when nothing left. */
  lastSent: AssistantSent | null;
  /** AI may not be asked any more. */
  onWithdrawn: () => void;
};

/** What the next question may take along, and what the last one did. */
export function DataScope({ options, error, retrying, onRetry, kinds, onToggle, lastSent, onWithdrawn }: DataScopeProps) {
  const consents = useConsents().data;
  return (
    // Next to the question on a wide screen, where only the outline shows that "Ubah data" leads here.
    <section aria-labelledby={SCOPE} className="grid min-w-0 gap-4 rounded-sm outline-offset-12 has-[h2:focus]:outline-2 has-[h2:focus]:outline-iuno-blue-soft">
      <div className="grid gap-1">
        <h2 id={SCOPE} tabIndex={-1} className="m-0 text-section font-strong tracking-title scroll-my-32 outline-none">Data yang boleh dipakai</h2>
        <p className="m-0 text-sm leading-relaxed text-muted-foreground">Berlaku untuk pertanyaan berikutnya. Yang dimatikan tidak dibaca sama sekali.</p>
      </div>
      {options === undefined
        ? error === null
          ? <div role="status" aria-busy="true"><span className="sr-only">Memuat pilihan data…</span><Skeleton className="h-90 rounded-lg" /></div>
          : <div role="alert" className="grid justify-items-start gap-3 text-sm leading-relaxed text-negative">{describeApiError(error)}<Button variant="secondary" disabled={retrying} onClick={onRetry}>Coba lagi</Button></div>
        : <ul className="m-0 grid list-none gap-4 p-0">
            {ALL_KINDS.map((kind) => (
              <Kind
                key={kind} kind={kind} isOn={kinds.includes(kind)} wasSent={lastSent?.dataKinds.includes(kind) ?? false} consents={consents}
                obstacle={options.dataKinds.find((option) => option.kind === kind)?.obstacle ?? null}
                onChange={(isOn) => onToggle(kind, isOn)}
              />
            ))}
          </ul>}
      <div className="grid justify-items-start gap-1 border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">
        <p className="m-0">Transaksi satu per satu, catatannya, nama akun, dan emailmu tidak pernah dikirim.</p>
        {consents && isGranted(consents, "ai_processing") && <Withdraw type="ai_processing" consents={consents} onWithdrawn={onWithdrawn}>Kamu mengizinkan {consents.aiProvider.name} memproses data di atas.</Withdraw>}
      </div>
    </section>
  );
}

type AiConsent = "ai_processing" | "ai_journal_processing";
/** For the provider in use. The journal needs its own consent on top of the other one. */
const isGranted = ({ items, aiProvider }: ConsentList, consent: AiConsent) => items.some(({ type, provider, status }) => type === consent && provider === aiProvider.id && status === "granted");

type KindProps = { kind: AssistantDataKind; isOn: boolean; wasSent: boolean; consents: ConsentList | undefined; obstacle: AssistantOptions["dataKinds"][number]["obstacle"]; onChange: (isOn: boolean) => void };

function Kind({ kind, isOn, wasSent, consents, obstacle, onChange }: KindProps) {
  const id = useId();
  const focusAfterRender = useFocusAfterRender();
  const { label, contents, record } = DATA_KINDS[kind];
  const needsConsent = obstacle === "no_consent";
  return (
    <li className="flex items-start gap-3">
      <Checkbox id={id} className="mt-0.5" checked={isOn && !needsConsent} disabled={needsConsent} aria-describedby={`${id}-help`} onCheckedChange={(checked) => onChange(checked === true)} />
      <div className="grid min-w-0 justify-items-start gap-0.5 text-sm leading-relaxed">
        <label htmlFor={id} className="cursor-pointer font-strong">{label}</label>
        <div id={`${id}-help`} className="grid justify-items-start gap-0.5 text-xs leading-relaxed text-muted-foreground">
          <span>{contents}</span>
          {wasSent && <span className="flex items-center gap-1.5 text-iuno-blue-soft"><Icon name="check" className="size-3.5 shrink-0" />Dipakai di pertanyaan terakhir</span>}
          {obstacle === "nothing_recorded" && <span>Belum ada datanya. <Step {...record} /></span>}
          {obstacle === "no_allowed_entries" && <span>Belum ada entri yang kamu izinkan dibaca AI. <Step {...record} /></span>}
        </div>
        {kind === "journal" && !needsConsent && consents && isGranted(consents, "ai_journal_processing") && (
          <Withdraw type="ai_journal_processing" consents={consents} onWithdrawn={() => onChange(false)}>{consents.aiProvider.name} boleh membaca entri yang kamu izinkan.</Withdraw>
        )}
        {needsConsent && consents && (isGranted(consents, "ai_processing") ? <JournalConsent consents={consents} onAllowed={() => focusAfterRender(() => document.querySelector<HTMLElement>(`[id="${id}"]:enabled`))} /> : <span className="text-xs text-muted-foreground">Izinkan AI menjawab pertanyaanmu dulu.</span>)}
      </div>
    </li>
  );
}

const Step = ({ href, label }: { href: string; label: string }) => <Link href={href} className="text-iuno-blue-soft underline underline-offset-4 [--touch-min:0]">{label}</Link>;

/** Says what is allowed, with a way to take it back. */
function Withdraw({ type, consents: { aiProvider }, onWithdrawn, children }: { type: AiConsent; consents: ConsentList; onWithdrawn: () => void; children: React.ReactNode }) {
  const record = useRecordConsent();
  return (
    <div className="flex flex-wrap items-center gap-x-3 text-xs leading-relaxed text-muted-foreground">
      <span>{children}</span>
      <button type="button" disabled={record.isPending} className="inline-flex min-h-touch cursor-pointer items-center text-iuno-blue-soft underline underline-offset-4 disabled:cursor-not-allowed disabled:opacity-55" onClick={() => void record.mutateAsync({ type, provider: aiProvider.id, granted: false }).then(onWithdrawn, showsItself)}>{record.isPending ? "Mencabut…" : type === "ai_processing" ? "Cabut izin AI" : "Cabut izin jurnal"}</button>
      {record.error && <span role="alert" className="text-negative">{describeApiError(record.error)}</span>}
    </div>
  );
}

function JournalConsent({ consents: { aiProvider: { id, name }, documentVersions }, onAllowed }: { consents: ConsentList; onAllowed: () => void }) {
  const record = useRecordConsent();
  return (
    <div className="grid justify-items-start gap-2 pt-1 text-xs leading-relaxed text-muted-foreground">
      <span>Butuh izin tersendiri. Setelah itu, jurnal tetap baru ikut kalau kamu menyalakannya di sini.</span>
      <OnlineButton
        variant="secondary" disabled={record.isPending}
        onClick={() => void record.mutateAsync({ type: "ai_journal_processing", provider: id, granted: true, documentVersion: documentVersions.ai_journal_processing }).then(onAllowed, showsItself)}
      >{record.isPending ? "Menyimpan…" : `Izinkan ${name} membaca`}</OnlineButton>
      {record.error && <span role="alert" className="text-negative">{describeApiError(record.error)}</span>}
    </div>
  );
}

import type { AiModelChoice, AiModelList, Settings } from "@iuno/contracts";
import { useState } from "react";
import { Money } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { LegalText } from "@/components/legal-text";
import { OnlineButton } from "@/components/online-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { describeApiError } from "@/lib/api/errors";
import { formatDate, formatNumber } from "@/lib/format";
import type { LegalDocument } from "@/lib/legal-documents";
import { showsItself, useRecordConsent } from "@/lib/queries/ai";
import { useConsents } from "@/lib/queries/onboarding";
import { useSaveSettings } from "@/lib/queries/settings";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";

type Model = AiModelList["items"][number];
type Provider = Model["provider"];
type Role = "main" | "backup";
/** What to do once the provider may receive data. Null when the model is in use already. */
type Wish = { model: Model; role: Role | null };

/** Where the server reads each key from. The keys themselves never get here. */
const KEY_NAMES: Record<string, string> = { openai: "OPENAI_API_KEY", anthropic: "ANTHROPIC_API_KEY", google: "GEMINI_API_KEY" };
const code = (text: string) => <code className="rounded-sm bg-crater px-1.5 py-0.5 wrap-anywhere text-foreground">{text}</code>;

/** Why nobody can choose it on this server, and what whoever runs the server can do. */
function Obstacle({ model: { provider, obstacle, evaluation } }: { model: Model }) {
  switch (obstacle) {
    case null: return null;
    case "not_configured": return <>API key-nya belum ada di server. Isi {code(KEY_NAMES[provider.id] ?? "AI_COMPATIBLE_API_KEY")} di berkas .env, lalu nyalakan ulang API-nya.</>;
    case "no_price": return <>Harganya belum diisi di server, jadi budgetmu tidak bisa dijaga. Isi {code("AI_COMPATIBLE_INPUT_PRICE")} dan {code("AI_COMPATIBLE_OUTPUT_PRICE")} di berkas .env.</>;
    case "not_evaluated": return <>{evaluation.status === "failed" ? "Tidak lolos evaluasi Iuno, jadi jawabannya belum bisa dipercaya." : <>{evaluation.status === "outdated" ? "Dinilai dengan prompt yang lama, jadi perlu dinilai ulang." : "Belum dinilai dengan evaluasi Iuno."} Jalankan {code("pnpm ai:eval:live")} di server.</>}</>;
  }
}

const choiceOf = ({ provider, id }: Model): AiModelChoice => ({ provider: provider.id, id });
const isChoice = ({ provider, id }: Model, choice: AiModelChoice | null) => choice?.provider === provider.id && choice.id === id;

/** What to save so that `model` gets this role, and does not have both. */
function changesFor({ model, role }: { model: Model; role: Role }, { aiBackupModel }: Settings): Partial<Settings> {
  if (role === "backup") return { aiBackupModel: choiceOf(model) };
  return {
    // The default is followed instead of chosen, as it was at the start.
    aiModel: model.isDefault ? null : choiceOf(model),
    ...(isChoice(model, aiBackupModel) ? { aiBackupModel: null } : {}),
  };
}

type ModelListProps = { models: readonly Model[]; settings: Settings; privacyNotice: LegalDocument };

/** Every model of the server by provider, with what it costs and why it cannot be chosen. */
export function ModelList({ models, settings, privacyNotice }: ModelListProps) {
  const save = useSaveSettings();
  const keyFor = useIdempotencyKey();
  const [asking, setAsking] = useState<Wish | null>(null);
  const providers = models.map(({ provider }) => provider).filter((provider, index, all) => all.findIndex(({ id }) => id === provider.id) === index);

  async function change(changes: Partial<Settings>, message: string) {
    if (save.isPending) return;
    try {
      await save.mutateAsync({ settings, changes, idempotencyKey: keyFor([settings.version, changes]) });
      toast.success(message);
    } catch (error) {
      toast.error("Pilihan model belum tersimpan", describeApiError(error));
    }
  }
  function assign(wish: { model: Model; role: Role }) {
    void change(changesFor(wish, settings), wish.role === "main" ? `${wish.model.name} jadi model utama` : `${wish.model.name} jadi cadangan`);
  }
  const wantToUse = (model: Model, role: Role) => model.hasConsent ? assign({ model, role }) : setAsking({ model, role });

  return (
    <>
      <div className="grid gap-8">
        {providers.map((provider) => {
          const own = models.filter((model) => model.provider.id === provider.id);
          return (
            <section key={provider.id} aria-label={provider.name} className="grid gap-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h3 className="m-0 text-sm font-strong">{provider.name}</h3>
                <p className="m-0 text-xs text-muted-foreground">{own.some(({ hasConsent }) => hasConsent) ? "Kamu mengizinkannya memproses datamu" : "Belum kamu izinkan memproses data"}</p>
              </div>
              {own.every(({ obstacle, use }) => obstacle === "not_configured" && use !== "backup") ? <WithoutKey models={own} /> : <ul className="m-0 grid list-none gap-2 p-0">
                {own.map((model) => <ModelRow key={model.id} model={model} isSaving={save.isPending} onUse={(role) => wantToUse(model, role)} onAllow={() => setAsking({ model, role: null })} onDrop={() => void change({ aiBackupModel: null }, "Model cadangan dilepas")} />)}
              </ul>}
            </section>
          );
        })}
      </div>
      <ConsentDialog wish={asking} privacyNotice={privacyNotice} onClose={() => setAsking(null)} onAllowed={({ model, role }) => { setAsking(null); if (role !== null) assign({ model, role }); else toast.success(`${model.provider.name} sekarang boleh dipakai`); }} />
    </>
  );
}

/** One thing stands in the way of all of them, so it is said once. */
function WithoutKey({ models }: { models: readonly Model[] }) {
  const [first] = models;
  const main = models.find(({ use }) => use === "main");
  if (first === undefined) return null;
  return (
    <div className="grid gap-1.5 rounded-xl bg-card p-5 text-sm leading-relaxed shadow-lit">
      <p className="m-0"><span className="font-strong text-warning">Belum bisa dipilih.</span> <Obstacle model={first} /></p>
      <p className="m-0 text-muted-foreground">Setelah itu tersedia {models.map(({ name }) => name).join(", ")}.{main !== undefined && ` Model utama yang dipakai sekarang, ${main.name}, termasuk di sini.`}</p>
    </div>
  );
}

function ModelRow({ model, isSaving, onUse, onAllow, onDrop }: { model: Model; isSaving: boolean; onUse: (role: Role) => void; onAllow: () => void; onDrop: () => void }) {
  const { name, use, isDefault, obstacle, hasConsent, prices, typicalCost, evaluation } = model;
  return (
    <li className="grid gap-4 rounded-xl bg-card p-5 shadow-lit">
      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="m-0 font-strong wrap-anywhere">{name}</h4>
          {use === "main" && <Badge variant="positive"><Icon name="check" />Utama</Badge>}
          {use === "backup" && <Badge>Cadangan</Badge>}
          {isDefault && <Badge variant="neutral">Bawaan server</Badge>}
        </div>
        {obstacle !== null && <p className="m-0 text-sm leading-relaxed"><span className="font-strong text-warning">Belum bisa dipilih.</span> <Obstacle model={model} /></p>}
        {typicalCost !== null && <p className="m-0 text-sm text-muted-foreground">Sekitar <Money value={typicalCost} fractionDigits={0} /> per rekomendasi</p>}
        {prices !== null && <p className="m-0 text-xs leading-relaxed text-muted-foreground">US${formatNumber(prices.input)} per 1 juta token masukan, US${formatNumber(prices.output)} keluaran{prices.checkedOn !== null && `, harga per ${formatDate(prices.checkedOn)}`}.{evaluation.status === "passed" && evaluation.judgedOn !== null && ` Lolos evaluasi ${formatDate(evaluation.judgedOn)}.`}</p>}
      </div>
      {(obstacle === null ? use !== "main" || !hasConsent : use === "backup") && (
        <div className="flex flex-wrap gap-2">
          {use === "main" && <OnlineButton aria-disabled={isSaving} onClick={onAllow}>Izinkan {model.provider.name}</OnlineButton>}
          {use !== "main" && obstacle === null && <OnlineButton variant="secondary" aria-label={`Jadikan ${name} model utama`} aria-disabled={isSaving} onClick={() => onUse("main")}>Jadikan utama</OnlineButton>}
          {use === null && <OnlineButton variant="ghost" aria-label={`Jadikan ${name} model cadangan`} aria-disabled={isSaving} onClick={() => onUse("backup")}>Jadikan cadangan</OnlineButton>}
          {use === "backup" && <OnlineButton variant="ghost" aria-label={`Lepas ${name} dari cadangan`} aria-disabled={isSaving} onClick={onDrop}>Lepas cadangan</OnlineButton>}
        </div>
      )}
    </li>
  );
}

function ConsentDialog({ wish, privacyNotice, onAllowed, onClose }: { wish: Wish | null; privacyNotice: LegalDocument; onAllowed: (wish: Wish) => void; onClose: () => void }) {
  // It keeps its text while it closes.
  const [shown, setShown] = useState(wish);
  if (wish !== null && wish !== shown) setShown(wish);
  return (
    <Dialog open={wish !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      {shown && <DialogContent><Consent key={shown.model.provider.id} provider={shown.model.provider} privacyNotice={privacyNotice} onAllowed={() => onAllowed(shown)} /></DialogContent>}
    </Dialog>
  );
}

function Consent({ provider: { id, name, notice }, privacyNotice, onAllowed }: { provider: Provider; privacyNotice: LegalDocument; onAllowed: () => void }) {
  const { data: consents, error, isFetching, refetch } = useConsents();
  const record = useRecordConsent();
  // Never record consent to a text that this page does not show.
  const isCurrent = consents?.documentVersions.ai_processing === privacyNotice.version;
  return (
    <>
      <DialogHeader>
        <DialogTitle>Izinkan {name} memproses datamu?</DialogTitle>
        <DialogDescription>Izin untuk penyedia lain tidak berlaku di sini, jadi {name} butuh izinnya sendiri.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-3 text-sm leading-relaxed">
        <p className="m-0">Saat kamu meminta rekomendasi atau bertanya di Assistant, Iuno mengirim data yang diperlukan ke {name}, termasuk nominal dan nama tujuanmu. Nama akun, email, dan transaksi satu per satu tidak ikut. Izin ini bisa dicabut kapan saja.</p>
        {notice !== null && <p className="m-0 flex items-start gap-3 rounded-md bg-warning/10 px-4 py-3"><Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warning" /><span>{notice}</span></p>}
        {consents !== undefined && isCurrent && (
          <details>
            <summary className="flex min-h-touch cursor-pointer items-center text-iuno-blue-soft underline-offset-4 hover:underline">Baca pemberitahuan privasi versi {privacyNotice.version}</summary>
            <LegalText label="Isi pemberitahuan privasi" className="max-h-60">{privacyNotice.content}</LegalText>
          </details>
        )}
        {consents !== undefined && !isCurrent && <p role="alert" className="m-0">Pemberitahuan privasinya sudah diperbarui. Muat ulang halaman ini untuk membaca versi yang berlaku.</p>}
        {(record.error ?? (consents === undefined ? error : null)) !== null && <p role="alert" className="m-0 text-negative">{describeApiError(record.error ?? error)}</p>}
      </div>
      <DialogFooter>
        <DialogClose asChild><Button variant="ghost">Batal</Button></DialogClose>
        {consents === undefined && error !== null ? <Button disabled={isFetching} onClick={() => void refetch()}>{isFetching ? "Memuat…" : "Coba lagi"}</Button>
          : consents !== undefined && !isCurrent ? <Button onClick={() => window.location.reload()}>Muat ulang</Button>
          : <OnlineButton disabled={consents === undefined || record.isPending} onClick={() => void record.mutateAsync({ type: "ai_processing", provider: id, granted: true, documentVersion: privacyNotice.version }).then(onAllowed, showsItself)}>{record.isPending ? "Menyimpan…" : `Izinkan ${name}`}</OnlineButton>}
      </DialogFooter>
    </>
  );
}

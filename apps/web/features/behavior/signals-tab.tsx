import type { BehaviorSignal, BehaviorSignalType } from "@iuno/contracts";
import { useState } from "react";
import { OnlineButton } from "@/components/online-button";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { describeApiError } from "@/lib/api/errors";
import { useAnswerSignal, useCorrectSignal, useCurrentSignals, useEarlierSignals, useRemoveSignal } from "@/lib/queries/behavior";
import { useSaveSettings, useSettings } from "@/lib/queries/settings";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { CorrectionForm } from "./correction-form";
import { PatternSwitches } from "./pattern-switches";
import { SignalCard, type SignalActions } from "./signal-card";
import { SIGNALS } from "./signal-texts";

const HEADING = "patterns-heading";
const SWITCHES = "pattern-switches-heading";
/** The card that had the focus may be gone. */
const focusList = () => document.getElementById(HEADING)?.focus();
const heading = "m-0 text-section font-strong tracking-title outline-none scroll-mt-32";
const text = "m-0 max-w-[680px] text-sm leading-relaxed text-muted-foreground";
const list = "m-0 grid list-none gap-4 p-0";

/** What Iuno sees in the decisions of the user, and everything they can say about it. */
export function SignalsTab() {
  const settings = useSettings();
  const current = useCurrentSignals();
  const [showsEarlier, setShowsEarlier] = useState(false);
  const earlier = useEarlierSignals(showsEarlier);
  const [correcting, setCorrecting] = useState<BehaviorSignal | null>(null);
  const [removing, setRemoving] = useState<BehaviorSignal | null>(null);
  const answer = useAnswerSignal();
  const restore = useCorrectSignal();
  const change = useSaveSettings();
  const keyFor = useIdempotencyKey();

  const failed = [settings, current].filter(({ isError }) => isError);
  const isOn = settings.data?.behaviorSignals;
  const allOff = isOn !== undefined && Object.values(isOn).every((on) => !on);
  const busy = answer.isPending || restore.isPending || change.isPending;
  // The list may have a newer version by now.
  const newest = (signal: BehaviorSignal) => [...current.data ?? [], ...earlier.data ?? []].find(({ id }) => id === signal.id) ?? signal;

  function run(work: Promise<unknown>, done: () => void) {
    void work.then(done, (error: unknown) => toast.error("Belum tersimpan", describeApiError(error)));
  }
  function switchTo(type: BehaviorSignalType, on: boolean, done: () => void) {
    if (settings.data === undefined) return;
    run(change.mutateAsync({ settings: settings.data, changes: { behaviorSignals: { ...settings.data.behaviorSignals, [type]: on } }, idempotencyKey: keyFor([settings.data.version, type, on]) }), done);
  }

  const actionsFor = (signal: BehaviorSignal): SignalActions => ({
    busy,
    onConfirm: () => run(answer.mutateAsync({ signal, answer: "confirm", idempotencyKey: keyFor(["confirm", signal.id, signal.version]) }), () => { toast.success("Dicatat sebagai benar"); focusList(); }),
    onDismiss: () => run(answer.mutateAsync({ signal, answer: "dismiss", idempotencyKey: keyFor(["dismiss", signal.id, signal.version]) }), () => {
      toast.success("Ditandai salah", "Pola ini tidak lagi memengaruhi rekomendasimu, dan bukti yang sama tidak memunculkannya lagi.");
      focusList();
    }),
    // As it was before it was dismissed.
    onRestore: () => {
      const input = { excludedEvidence: signal.evidence.filter(({ counts }) => !counts).map(({ key }) => key), note: signal.note };
      run(restore.mutateAsync({ signal, input, idempotencyKey: keyFor(["restore", signal.id, signal.version]) }), () => { toast.success("Pola dikembalikan"); focusList(); });
    },
    onCorrect: () => setCorrecting(signal),
    onRemove: () => setRemoving(signal),
    onSwitchOff: () => switchTo(signal.type, false, () => { toast.success("Pola dimatikan", "Nyalakan lagi kapan saja di bagian Pola yang dicari."); focusList(); }),
  });
  const cards = (signals: readonly BehaviorSignal[]) => signals.map((signal) => <SignalCard key={signal.id} signal={signal} isOn={isOn?.[signal.type] ?? true} actions={actionsFor(signal)} />);

  return (
    <div className="grid gap-14">
      <section aria-labelledby={HEADING} className="grid gap-5">
        <div className="grid gap-2">
          <h2 id={HEADING} tabIndex={-1} className={heading}>Pola di keputusanmu</h2>
          <p className={text}>Dihitung dari transaksi, jurnal, dan keputusan yang kamu catat, tanpa AI. Yang dilihat adalah keputusannya, bukan kepribadianmu, dan kamu bisa mengoreksi semuanya.</p>
        </div>
        {failed[0] && <ErrorState as="h3" title={current.data ? "Pola terbaru belum dapat dimuat" : "Pola belum dapat dimuat"} description={describeApiError(failed[0].error)} retrying={failed.some(({ isFetching }) => isFetching)} onRetry={() => failed.forEach(({ refetch }) => void refetch())} />}
        {current.data === undefined || isOn === undefined ? failed.length === 0 && <ContentSkeleton shape="rows" />
          : allOff ? <EmptyState icon="moon" title="Semua pola dimatikan" description="Iuno tidak mencari pola apa pun, dan rekomendasimu tidak memakainya." action={<Button variant="secondary" onClick={() => document.getElementById(SWITCHES)?.focus()}>Pilih yang ingin dinyalakan</Button>} />
          : current.data.length === 0 ? <EmptyState icon="activity" title="Belum ada pola yang terlihat" description="Iuno baru menampilkan pola kalau buktinya cukup. Semakin lengkap transaksi dan jurnalmu, semakin banyak yang bisa diperiksa." />
          : <ul aria-label="Pola yang berlaku sekarang" className={list}>{cards(current.data)}</ul>}
      </section>

      <section aria-labelledby={SWITCHES} className="grid gap-5">
        <div className="grid gap-2">
          <h2 id={SWITCHES} tabIndex={-1} className={heading}>Pola yang dicari</h2>
          <p className={text}>Yang kamu matikan tidak dicari dan tidak memengaruhi rekomendasi. Perubahan langsung tersimpan. Setelah dinyalakan, hasilnya bisa muncul beberapa saat kemudian.</p>
        </div>
        {settings.data ? <PatternSwitches settings={settings.data} changing={change.isPending ? change.variables.changes.behaviorSignals ?? null : null} onChange={(type, on) => switchTo(type, on, () => undefined)} /> : !settings.isError && <ContentSkeleton shape="rows" />}
      </section>

      <section aria-label="Pola sebelumnya" className="grid justify-items-start gap-5">
        <Button variant="ghost" aria-expanded={showsEarlier} onClick={() => setShowsEarlier(!showsEarlier)}>{showsEarlier ? "Sembunyikan pola sebelumnya" : "Tampilkan pola sebelumnya"}</Button>
        {showsEarlier && (
          <div className="grid w-full gap-4">
            {earlier.isError && <ErrorState as="h3" title="Pola sebelumnya belum dapat dimuat" description={describeApiError(earlier.error)} retrying={earlier.isFetching} onRetry={() => void earlier.refetch()} />}
            {earlier.data === undefined ? !earlier.isError && <ContentSkeleton shape="rows" />
              : earlier.data.length === 0 && !earlier.hasNextPage ? <p role="status" className={text}>Belum ada pola yang berakhir, dimatikan, atau kamu tandai salah.</p>
              : <ul aria-label="Pola yang tidak berlaku lagi" className={list}>{cards(earlier.data)}</ul>}
            {earlier.hasNextPage && !earlier.isError && <Button variant="secondary" className="justify-self-center" disabled={earlier.isFetchingNextPage} onClick={() => void earlier.fetchNextPage()}>{earlier.isFetchingNextPage ? "Memuat…" : "Muat berikutnya"}</Button>}
          </div>
        )}
      </section>

      <Dialog open={correcting !== null} onOpenChange={(open) => { if (!open) setCorrecting(null); }}>
        {correcting && (
          <DialogContent onInteractOutside={(event) => event.preventDefault()} onCloseAutoFocus={(event) => { event.preventDefault(); focusList(); }}>
            <CorrectionForm
              signal={newest(correcting)}
              onSaved={(staysInForce) => {
                setCorrecting(null);
                if (staysInForce) toast.success("Koreksi tersimpan");
                else toast.success("Koreksi tersimpan", "Bukti yang tersisa tidak cukup, jadi pola ini tidak berlaku lagi.");
              }}
            />
          </DialogContent>
        )}
      </Dialog>
      {removing && <RemoveConfirmation signal={newest(removing)} onClose={() => setRemoving(null)} />}
    </div>
  );
}

function RemoveConfirmation({ signal, onClose }: { signal: BehaviorSignal; onClose: () => void }) {
  const { mutateAsync, isPending, error } = useRemoveSignal();
  const keyFor = useIdempotencyKey();
  const remove = () => void mutateAsync({ signal, idempotencyKey: keyFor([signal.id, signal.version]) }).then(() => { onClose(); toast.success("Pola dihapus"); }, () => undefined);
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !isPending) onClose(); }}>
      <DialogContent onCloseAutoFocus={(event) => { event.preventDefault(); focusList(); }}>
        <DialogHeader>
          <DialogTitle>Hapus pola ini?</DialogTitle>
          <DialogDescription>{SIGNALS[signal.type].name}. Isinya dan catatanmu dihapus, dan tidak bisa dikembalikan. Bukti yang sama tidak memunculkannya lagi. Transaksi dan jurnalmu tidak berubah.</DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="m-0 rounded-md bg-negative/10 p-4 text-sm leading-relaxed">{describeApiError(error)}</p>}
        <DialogFooter>
          <DialogClose asChild><Button variant="ghost" disabled={isPending}>Kembali</Button></DialogClose>
          <OnlineButton variant="destructive" disabled={isPending} onClick={remove}>{isPending ? "Menghapus…" : "Ya, hapus"}</OnlineButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

import type { BehaviorSignal, BehaviorSignalStatus } from "@iuno/contracts";
import { useId, useState } from "react";
import { Confidence } from "@/components/data/status";
import { DateTime } from "@/components/data/values";
import { OnlineButton } from "@/components/online-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EvidenceLine } from "./evidence-line";
import { SIGNALS } from "./signal-texts";

const ANSWERS: Record<BehaviorSignalStatus, string | null> = { active: null, confirmed: "Kamu benarkan", corrected: "Kamu koreksi", dismissed: "Kamu tandai salah" };

export type SignalActions = {
  busy: boolean;
  onConfirm: () => void;
  onDismiss: () => void;
  onRestore: () => void;
  onCorrect: () => void;
  onRemove: () => void;
  onSwitchOff: () => void;
};

const Fact = ({ term, children }: { term: string; children: React.ReactNode }) => (
  <div className="grid content-start gap-1"><dt className="text-xs text-muted-foreground">{term}</dt><dd className="m-0 text-sm leading-relaxed">{children}</dd></div>
);

/** One pattern, what it rests on, and everything that the user can say about it. */
export function SignalCard({ signal, isOn, actions }: { signal: BehaviorSignal; isOn: boolean; actions: SignalActions }) {
  const { type, summary, suggestion, effect, confidence, status, note, isInForce, evidence, updatedAt } = signal;
  const { name, meaning } = SIGNALS[type];
  const titleId = useId();
  const evidenceId = useId();
  const [open, setOpen] = useState(false);
  const answer = ANSWERS[status];
  const { busy } = actions;
  return (
    <li>
      <article aria-labelledby={titleId} className="grid gap-5 rounded-xl bg-card p-5 shadow-lit sm:p-7">
        <div className="grid gap-3">
          <h3 id={titleId} className="m-0 text-section font-strong tracking-title">{name}</h3>
          {(answer !== null || !isInForce) && (
            <p className="m-0 flex flex-wrap items-center gap-2">
              {answer !== null && <Badge variant="neutral">{answer}</Badge>}
              {!isInForce && status !== "dismissed" && <Badge variant="neutral">{isOn ? "Sudah berakhir" : "Dimatikan"}</Badge>}
              {!isInForce && <span className="text-xs text-muted-foreground">Terakhir berubah <DateTime value={updatedAt} /></span>}
            </p>
          )}
          <p className="m-0 max-w-[62ch] text-lg leading-relaxed text-pretty">{summary}</p>
        </div>
        <Confidence level={confidence} reason="Seberapa banyak buktinya, bukan seberapa kuat polanya." />
        <dl className="m-0 grid gap-4 sm:grid-cols-2">
          <Fact term="Artinya">{meaning}</Fact>
          <Fact term="Yang bisa kamu coba">{suggestion}</Fact>
          {effect !== null && <Fact term="Yang dilakukan Iuno">{effect}</Fact>}
          {note !== null && <Fact term="Catatanmu"><span className="whitespace-pre-line wrap-anywhere">{note}</span></Fact>}
        </dl>
        <div className="grid gap-3">
          <Button variant="ghost" className="justify-self-start" aria-expanded={open} aria-controls={evidenceId} onClick={() => setOpen(!open)}>{open ? "Tutup bukti" : `Lihat ${evidence.length} bukti`}</Button>
          <ul id={evidenceId} hidden={!open} aria-label="Bukti" className={open ? "m-0 grid list-none gap-4 p-0" : undefined}>{evidence.map((item) => <EvidenceLine key={item.key} evidence={item} />)}</ul>
        </div>
        <div role="group" aria-label={`Tanggapanmu: ${name}`} className="grid gap-3 border-t border-border pt-5">
          {isInForce && <p className="m-0 text-sm text-muted-foreground">Apakah ini menggambarkan keputusanmu?</p>}
          <div className="flex flex-wrap gap-2">
            {isInForce && status !== "confirmed" && <OnlineButton variant="secondary" disabled={busy} onClick={actions.onConfirm}>Benar</OnlineButton>}
            {isInForce && <OnlineButton variant="secondary" disabled={busy} onClick={actions.onDismiss}>Salah</OnlineButton>}
            {status === "dismissed" && <OnlineButton variant="secondary" disabled={busy} onClick={actions.onRestore}>Kembalikan</OnlineButton>}
            {status !== "dismissed" && <Button variant="secondary" disabled={busy} onClick={actions.onCorrect}>Ubah bukti</Button>}
            <Button variant="ghost" disabled={busy} onClick={actions.onRemove}>Hapus</Button>
            {isInForce && <Button variant="ghost" disabled={busy} onClick={actions.onSwitchOff}>Matikan pola ini</Button>}
          </div>
        </div>
      </article>
    </li>
  );
}

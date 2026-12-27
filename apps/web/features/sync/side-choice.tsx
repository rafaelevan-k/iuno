import { useState } from "react";
import { OnlineButton } from "@/components/online-button";
import { StepActions } from "@/components/ui/step-actions";
import type { Settling } from "./conflict-page";
import { CHOOSE_FIRST, VersionChoice } from "./version-choice";

export type Side = "device" | "server";
export const SIDE_NAMES: Record<Side, string> = { device: "Versi perangkat", server: "Versi server" };
export const RESULTS: Record<Side, string> = { device: "Versi perangkat sekarang dipakai.", server: "Versi server tetap dipakai." };

/** One version is used as it is. `about` says what that means for each. */
export function SideChoice({ about, hint, serverVersion, onChoose, busy, error, children }: { about: Record<Side, React.ReactNode>; hint?: string; serverVersion: number | null; children?: React.ReactNode } & Settling) {
  const [side, setSide] = useState<Side | null>(null);
  const [isMissing, setIsMissing] = useState(false);
  return (
    <section className="grid gap-6">
      <VersionChoice
        question="Mana yang benar?"
        hint={hint}
        options={(["device", "server"] as const).map((value) => ({ value, title: SIDE_NAMES[value], about: about[value] }))}
        value={side}
        disabled={busy}
        error={isMissing ? CHOOSE_FIRST : undefined}
        onChange={(value) => { setSide(value as Side); setIsMissing(false); }}
      />
      <StepActions pending={busy} error={error}>
        {children}
        <OnlineButton size="lg" disabled={busy} onClick={() => { if (side === null) setIsMissing(true); else onChoose({ choice: side, serverVersion }, RESULTS[side]); }}>{busy ? "Menyimpan…" : "Pakai versi ini"}</OnlineButton>
      </StepActions>
    </section>
  );
}

/** Both sides came to the same by themselves. */
export function NothingToChoose({ serverVersion, onChoose, busy, error }: { serverVersion: number | null } & Settling) {
  return (
    <section className="grid gap-6">
      <p className="m-0 max-w-[68ch] text-sm leading-relaxed">Kedua versinya sekarang sama, jadi tidak ada yang perlu dipilih.</p>
      <StepActions pending={busy} error={error}>
        <OnlineButton size="lg" disabled={busy} onClick={() => onChoose({ choice: "server", serverVersion }, "Kedua versinya sudah sama.")}>{busy ? "Menyimpan…" : "Selesai"}</OnlineButton>
      </StepActions>
    </section>
  );
}

"use client";

import type { Instrument, WatchlistItem } from "@iuno/contracts";
import { useIsMutating } from "@tanstack/react-query";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { InstrumentForm } from "./instrument-form";
import { WatchForm } from "./watch-form";

/** The open form. `from` is the button that gets the focus back. */
export type OpenedForm = { from: string } & (
  | { kind: "instrument"; instrument: Instrument | null }
  | { kind: "watch"; instrument: Instrument; item: WatchlistItem | null }
);
export type OpenForm = (form: OpenedForm) => void;

export function ExploreDialog({ opened, onClose, returnFocus }: { opened: OpenedForm | null; onClose: () => void; returnFocus: (from: string) => void }) {
  const saving = useIsMutating() > 0;
  return (
    <Dialog open={opened !== null} onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      {opened && (
        <DialogContent
          {...(opened.kind === "instrument" ? { "aria-describedby": undefined } : {})}
          // A click next to the dialog must not throw away what was typed.
          onInteractOutside={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => { event.preventDefault(); returnFocus(opened.from); }}
        >
          {opened.kind === "instrument"
            ? <InstrumentForm instrument={opened.instrument} onSaved={(saved) => { onClose(); toast.success(opened.instrument ? "Data instrumen tersimpan" : "Instrumen ditambahkan", saved.name); }} />
            : <WatchForm instrument={opened.instrument} item={opened.item} onSaved={() => { onClose(); toast.success(opened.item ? "Pantauan tersimpan" : "Mulai dipantau", opened.instrument.name); }} />}
        </DialogContent>
      )}
    </Dialog>
  );
}

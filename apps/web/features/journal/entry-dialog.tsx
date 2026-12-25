import { useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { readDraft } from "@/lib/journal-drafts";
import { draftPlaceOf, EntryForm, type EntryFormProps } from "./entry-form";

type EntryDialogProps = Omit<EntryFormProps, "onSavingChange"> & { onClose: () => void; /** The focus goes back to where it came from. */ onReturn: () => void };

/** The form in a dialog. What is typed stays as a draft when it is closed. */
export function EntryDialog({ onClose, onReturn, ...form }: EntryDialogProps) {
  const [saving, setSaving] = useState(false);
  function close() {
    if (saving) return;
    onClose();
    void readDraft(draftPlaceOf(form)).then((draft) => {
      if (draft !== null) toast.success("Draf tersimpan di perangkat ini", form.entry === null && !form.pending ? "Lanjutkan kapan saja dari halaman ini." : "Buka entri ini lalu pilih Ubah untuk melanjutkan.");
    });
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent onInteractOutside={(event) => event.preventDefault()} onCloseAutoFocus={(event) => { event.preventDefault(); onReturn(); }}>
        <EntryForm {...form} onSavingChange={setSaving} />
      </DialogContent>
    </Dialog>
  );
}

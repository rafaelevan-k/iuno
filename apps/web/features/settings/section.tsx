import { useId } from "react";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { describeApiError } from "@/lib/api/errors";

/** One part of a settings page that is saved by itself. */
export function Section({ title, about, children }: { title: string; about?: React.ReactNode; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid min-w-0 gap-5">
      <div className="grid gap-1.5">
        <h2 id={id} className="m-0 text-section font-strong tracking-title">{title}</h2>
        {about && <p className="m-0 max-w-[62ch] text-sm leading-relaxed text-muted-foreground">{about}</p>}
      </div>
      {children}
    </section>
  );
}

type SaveActionsProps = {
  draft: { isDirty: boolean; isConflict: boolean; isSaving: boolean; error: Error | null; discard: () => void };
  label: string;
};

/** The end of a form that `useSettingsDraft` keeps. */
export function SaveActions({ draft: { isDirty, isConflict, isSaving, error, discard }, label }: SaveActionsProps) {
  return (
    <div className="grid gap-4">
      {isConflict && <p role="alert" className="m-0 rounded-md bg-warning/10 px-4 py-3 text-sm leading-relaxed">Bagian ini sudah diubah dari tempat lain, jadi isianmu belum disimpan. Simpan lagi kalau isianmu yang benar, atau batalkan untuk melihat yang tersimpan.</p>}
      {error !== null && <p role="alert" className="m-0 rounded-md bg-negative/10 px-4 py-3 text-sm leading-relaxed">{describeApiError(error)}</p>}
      <div className="flex flex-wrap items-center gap-3">
        {/* Not disabled while it saves: that would take the focus away. */}
        <OnlineButton type="submit" variant="secondary" aria-disabled={isSaving}>{isSaving ? "Menyimpan…" : label}</OnlineButton>
        {isDirty && !isSaving && <Button variant="ghost" onClick={discard}>Batalkan perubahan</Button>}
        <p role="status" className="m-0 text-sm text-muted-foreground">{isDirty && !isSaving ? "Belum disimpan" : ""}</p>
      </div>
    </div>
  );
}

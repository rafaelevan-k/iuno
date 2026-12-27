import type { Settings } from "@iuno/contracts";
import { Field } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { useSettingsDraft } from "@/lib/queries/settings";
import { SaveActions } from "./section";

type Kind = keyof Settings["retentionDays"];

const KINDS: { kind: Kind; label: string; hint: string; atLeast?: number }[] = [
  { kind: "assistantConversations", label: "Percakapan Assistant", hint: "Dihitung dari pertanyaan terakhirnya." },
  { kind: "deletedJournals", label: "Jurnal yang kamu hapus", hint: "Sudah hilang dari jurnalmu, tetapi isinya masih di server selama ini." },
  { kind: "syncPayloads", label: "Perubahan dari perangkat", hint: "Isi perubahan yang dicatat tanpa koneksi dan sudah selesai dikirim." },
  { kind: "exports", label: "Catatan ekspor", hint: "Hanya catatan bahwa ekspor pernah dibuat. Filenya selalu dihapus setelah 24 jam." },
  { kind: "aiUsageLogs", label: "Catatan pemakaian AI", hint: "Model, jumlah token, dan biayanya, tanpa isi pertanyaan. Budget bulanan dihitung dari sini, jadi paling singkat 90 hari.", atLeast: 62 },
];
const CHOICES = [1, 7, 14, 30, 90, 180, 365, 730, 1825, 3650];

const describeDays = (days: number) => days % 365 === 0 ? `${days / 365} tahun` : `${days} hari`;

/** How long what is not the main data stays. Shorter also removes what is older already. */
export function Retention({ settings }: { settings: Settings }) {
  const draft = useSettingsDraft(settings, ({ retentionDays }) => ({ retentionDays }));
  const { retentionDays } = draft.values;
  const shortened = KINDS.filter(({ kind }) => retentionDays[kind] < settings.retentionDays[kind]).map(({ label }) => label);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (draft.isDirty) draft.submit(() => toast.success("Masa simpan tersimpan", "Berlaku pada pembersihan berikutnya, paling lama satu jam lagi."));
    else toast.info("Masa simpan tidak berubah");
  }

  return (
    <form noValidate className="grid gap-6 rounded-xl bg-card p-5 shadow-lit sm:p-7" onSubmit={submit}>
      {KINDS.map(({ kind, label, hint, atLeast = 1 }) => {
        const days = retentionDays[kind];
        // The API takes any number of days.
        const choices = [...new Set([...CHOICES.filter((choice) => choice >= atLeast), settings.retentionDays[kind], days])].sort((left, right) => left - right);
        return (
          <Field key={kind} label={label} hint={hint} className="sm:grid-cols-[minmax(0,1fr)_10rem] sm:items-start sm:gap-x-6">
            {({ id, "aria-describedby": describedBy }) => (
              <Select value={String(days)} disabled={draft.isSaving} onValueChange={(value) => draft.change({ retentionDays: { ...retentionDays, [kind]: Number(value) } })}>
                <SelectTrigger id={id} aria-describedby={describedBy}><SelectValue /></SelectTrigger>
                <SelectContent>{choices.map((choice) => <SelectItem key={choice} value={String(choice)}>{describeDays(choice)}</SelectItem>)}</SelectContent>
              </Select>
            )}
          </Field>
        );
      })}
      <p role="status" className="m-0 rounded-md bg-warning/10 px-4 py-3 text-sm leading-relaxed empty:hidden">{shortened.length > 0 && `Yang sudah lebih lama dari batas baru dihapus setelah disimpan dan tidak bisa dikembalikan: ${shortened.join(", ")}.`}</p>
      <SaveActions draft={draft} label="Simpan masa simpan" />
    </form>
  );
}

import { WriteJournalEntrySchema, type WriteJournalEntry } from "@iuno/contracts";
import { mergeChange } from "@iuno/domain/sync";
import { useRef, useState } from "react";
import { OnlineButton } from "@/components/online-button";
import { StepActions } from "@/components/ui/step-actions";
import { useFocusAfterRender } from "@/lib/use-focus-after-render";
import { entryFields, FieldValue, type EntryFieldName } from "./conflict-fields";
import type { Settling } from "./conflict-page";
import { ConflictSection, useNames, versionsOfEntry, type EntryConflict } from "./conflict-parts";
import { NothingToChoose, RESULTS, SIDE_NAMES, SideChoice, type Side } from "./side-choice";
import { CHOOSE_FIRST, VersionChoice } from "./version-choice";
import { VersionTable } from "./version-table";

type Answer = Side | "both";
type Versions = Record<Side | "base", WriteJournalEntry>;
const FIELD_NAMES = Object.keys(WriteJournalEntrySchema.shape) as EntryFieldName[];
const isEqual = (one: WriteJournalEntry, other: WriteJournalEntry) => FIELD_NAMES.every((name) => one[name] === other[name]);

/** Thoughts can be put together: only what both sides changed is asked. */
export function EntryConflictForm({ conflict, ...settling }: { conflict: EntryConflict } & Settling) {
  const fields = entryFields(useNames(conflict));
  const versions = versionsOfEntry(conflict);
  const { device, server, base } = versions;
  const serverVersion = conflict.server?.version ?? null;
  const isSame = device && server ? isEqual(device, server) : device === server;
  if (isSame) return <NothingToChoose serverVersion={serverVersion} {...settling} />;
  return (
    <>
      <ConflictSection title={device && server ? "Yang berbeda" : "Isi entrinya"}><VersionTable label="Perbandingan versi" fields={FIELD_NAMES.map((name) => fields[name])} versions={versions} /></ConflictSection>
      {device && server && base
        ? <MergeForm versions={{ device, server, base }} fields={fields} serverVersion={serverVersion} {...settling} />
        : <SideChoice {...settling} serverVersion={serverVersion} about={{
          device: device === null ? "Hapus entrinya." : server === null ? "Simpan lagi sebagai entri baru." : "Pakai isi dari perangkat.",
          server: server === null ? "Biarkan entrinya terhapus." : "Simpan entrinya dengan isi dari server.",
        }} />}
    </>
  );
}

/** Both texts below each other, when that still fits. */
function bothOf(name: EntryFieldName, { device, server }: Versions): string | null {
  if (name !== "thesis" && name !== "expectation") return null;
  if (device[name] === null || server[name] === null) return null;
  const text = `${server[name]}\n\n${device[name]}`;
  return WriteJournalEntrySchema.shape[name].safeParse(text).success ? text : null;
}

function MergeForm({ versions, fields, serverVersion, onChoose, busy, error }: { versions: Versions; fields: ReturnType<typeof entryFields>; serverVersion: number | null } & Settling) {
  const { device, server, base } = versions;
  const { merged, disputed } = mergeChange<WriteJournalEntry>({ base, device, server });
  const combined = FIELD_NAMES.filter((name) => !disputed.includes(name) && merged[name] !== base[name]);
  const [answers, setAnswers] = useState<Partial<Record<EntryFieldName, Answer>>>({});
  const [isChecked, setIsChecked] = useState(false);
  const questions = useRef<HTMLElement>(null);
  const focusAfterRender = useFocusAfterRender();

  function submit() {
    if (disputed.some((name) => answers[name] === undefined)) {
      setIsChecked(true);
      return focusAfterRender(() => questions.current?.querySelector<HTMLElement>("[role='radiogroup'][aria-invalid='true'] [role='radio']"));
    }
    const chosen = disputed.map((name) => [name, answers[name] === "both" ? bothOf(name, versions) : versions[answers[name] as Side][name]]);
    const data: WriteJournalEntry = { ...merged, ...Object.fromEntries(chosen) };
    const side = (["server", "device"] as const).find((name) => isEqual(data, versions[name]));
    if (side) onChoose({ choice: side, serverVersion }, RESULTS[side]);
    else onChoose({ choice: "custom", serverVersion, data }, "Kedua versinya sudah digabung.");
  }

  return (
    <>
      {combined.length > 0 && (
        <ConflictSection title="Digabung otomatis" about="Ini tidak bertabrakan, jadi langsung dipakai apa pun yang kamu pilih di bawah.">
          <dl className="m-0 grid gap-4 rounded-md bg-iuno-blue/16 p-4 text-sm leading-relaxed">
            {combined.map((name) => (
              <div key={name} className="grid gap-0.5">
                <dt className="text-muted-foreground">{fields[name].label}, {device[name] === server[name] ? "sama di kedua versi" : merged[name] === device[name] ? "dari perangkat" : "dari server"}</dt>
                <dd className="m-0 wrap-anywhere"><FieldValue field={fields[name]} fields={merged} /></dd>
              </div>
            ))}
          </dl>
        </ConflictSection>
      )}
      <section ref={questions} className="grid gap-8">
        {disputed.length === 0 && <p className="m-0 max-w-[68ch] text-sm leading-relaxed">Perubahannya sekarang bisa digabung, jadi tidak ada yang perlu dipilih.</p>}
        {disputed.map((name) => (
          <VersionChoice
            key={name}
            question={`${fields[name].label} mana yang dipakai?`}
            options={[
              ...(["device", "server"] as const).map((side) => ({ value: side, title: SIDE_NAMES[side], about: <span className="line-clamp-3"><FieldValue field={fields[name]} fields={versions[side]} /></span> })),
              ...(bothOf(name, versions) === null ? [] : [{ value: "both", title: "Simpan keduanya", about: "Versi server dulu, lalu versi perangkat di bawahnya." }]),
            ]}
            value={answers[name] ?? null}
            disabled={busy}
            error={isChecked && answers[name] === undefined ? CHOOSE_FIRST : undefined}
            onChange={(answer) => setAnswers((current) => ({ ...current, [name]: answer as Answer }))}
          />
        ))}
        <StepActions pending={busy} error={error}>
          <OnlineButton size="lg" disabled={busy} onClick={submit}>{busy ? "Menyimpan…" : disputed.length === 0 ? "Simpan gabungannya" : "Simpan pilihan"}</OnlineButton>
        </StepActions>
      </section>
    </>
  );
}

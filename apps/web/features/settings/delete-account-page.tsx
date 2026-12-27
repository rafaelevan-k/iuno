"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { OnlineButton } from "@/components/online-button";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/states/page-states";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { SYNC_PAGE } from "@/features/sync/sync-address";
import { describeApiError } from "@/lib/api/errors";
import { needsSignIn } from "@/lib/auth/errors";
import { usePending } from "@/lib/offline/pending";
import { useAccountDeletion, useDeleteAccount } from "@/lib/queries/privacy";
import { DELETE_ACCOUNT_PAGE, PRIVACY_PAGE } from "@/lib/settings-address";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { DataExport } from "./data-export";
import { PlannedDeletion } from "./planned-deletion";
import { Section } from "./section";
import { SignInAgain } from "./sign-in-again";

const REMOVED = [
  "Transaksi, kepemilikan, dan semua perhitungan portofolionya",
  "Kondisi keuangan, profil risiko, dan tujuan, beserta riwayatnya",
  "Rekomendasi, keputusan, tinjauan, dan pola yang ditemukan",
  "Jurnal dan percakapan dengan Assistant",
  "Pengaturan, persetujuan, passkey, password, dan semua sesi masuk",
];
const KEPT = [
  "Katalog instrumen, harga, dan indikator, termasuk yang kamu tambahkan, tanpa namamu",
  "Bukti bahwa sebuah akun dihapus: nomor acak dan waktunya saja",
  "Cadangan database, sampai pengelola server menghapusnya",
  "Data yang sudah diterima penyedia AI, menurut kebijakan mereka",
];
const LIST = "m-0 grid list-disc gap-2 pl-5 text-sm leading-relaxed marker:text-muted-foreground";

/** Explains, offers a copy, makes sure who it is, and only then asks for the last word. */
export function DeleteAccountPage() {
  const { data, error, isFetching, refetch } = useAccountDeletion();
  return (
    <div className="grid gap-10">
      <PageHeader back={{ href: PRIVACY_PAGE, label: "Privasi dan data" }} title="Hapus akun" about="Akunmu dan semua datanya dihapus 7 hari setelah kamu memintanya. Setelah itu tidak ada yang bisa dikembalikan." />
      <div className="grid max-w-[760px] gap-12">
        {data === undefined
          ? error === null
            ? <div role="status" aria-busy="true" className="grid gap-4"><span className="sr-only">Memuat keadaan akunmu…</span><Skeleton className="h-64 rounded-xl" /></div>
            : <ErrorState title="Keadaan akunmu belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />
          : data.deletion !== null
            ? <PlannedDeletion deletion={data.deletion} />
            : <>
              <Section title="Yang dihapus"><ul className={LIST}>{REMOVED.map((item) => <li key={item}>{item}</li>)}</ul></Section>
              <Section title="Yang tersisa"><ul className={LIST}>{KEPT.map((item) => <li key={item}>{item}</li>)}</ul></Section>
              <Section title="Simpan salinannya dulu" about="Setelah kamu meminta penghapusan, file ekspornya ikut hilang. Unduh sekarang kalau kamu mungkin membutuhkannya."><DataExport next={DELETE_ACCOUNT_PAGE} /></Section>
              <Section title="Minta penghapusan" about="Semua perangkat langsung dikeluarkan, termasuk yang ini, dan data Iuno di perangkat ini dihapus. Dalam 7 hari kamu masih bisa masuk dan membatalkannya.">
                {data.needsSignIn
                  ? <SignInAgain next={DELETE_ACCOUNT_PAGE}>Kamu masuk lebih dari 10 menit yang lalu, jadi Iuno perlu memastikan ini benar kamu. File ekspor yang sudah dibuat hilang begitu kamu masuk lagi, jadi unduh dulu.</SignInAgain>
                  : <Confirmation />}
              </Section>
            </>}
      </div>
    </div>
  );
}

const PHRASE = "HAPUS AKUN";

function Confirmation() {
  const remove = useDeleteAccount();
  const keyFor = useIdempotencyKey();
  const unsent = usePending().length;
  const [typed, setTyped] = useState("");
  const [isWrong, setIsWrong] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (remove.isPending) return;
    const isRight = typed.trim().toUpperCase() === PHRASE;
    setIsWrong(!isRight);
    if (isRight) remove.mutate(keyFor("delete"));
    else input.current?.focus();
  }

  return (
    <form noValidate className="grid justify-items-start gap-6 rounded-xl bg-card p-5 shadow-lit sm:p-7" onSubmit={submit}>
      {unsent > 0 && <p className="m-0 w-full rounded-md bg-warning/10 px-4 py-3 text-sm leading-relaxed">{unsent} perubahan di perangkat ini belum terkirim dan langsung hilang, juga kalau nanti kamu membatalkan. <Link href={SYNC_PAGE} className="text-iuno-blue-soft underline underline-offset-4">Lihat perubahannya</Link></p>}
      <Field label={`Ketik ${PHRASE} untuk melanjutkan`} error={isWrong ? `Yang kamu ketik belum sama dengan ${PHRASE}.` : undefined} className="w-full max-w-80">
        {(control) => <Input {...control} ref={input} value={typed} autoComplete="off" autoCapitalize="characters" spellCheck={false} readOnly={remove.isPending} onChange={(event) => { setTyped(event.target.value); setIsWrong(false); }} />}
      </Field>
      {remove.error !== null && !needsSignIn(remove.error) && <p role="alert" className="m-0 text-sm leading-relaxed text-negative">{describeApiError(remove.error)}</p>}
      <OnlineButton type="submit" variant="destructive" aria-disabled={remove.isPending}>{remove.isPending ? "Menjadwalkan…" : "Hapus akunku 7 hari lagi"}</OnlineButton>
    </form>
  );
}

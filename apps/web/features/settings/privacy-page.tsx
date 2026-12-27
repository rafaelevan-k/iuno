"use client";

import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { describeApiError } from "@/lib/api/errors";
import type { LegalDocuments } from "@/lib/legal-documents";
import { useIsLoading } from "@/lib/queries/use-is-loading";
import { useConsents } from "@/lib/queries/onboarding";
import { useAccountDeletion, useDataExport } from "@/lib/queries/privacy";
import { useSettings } from "@/lib/queries/settings";
import { DELETE_ACCOUNT_PAGE, PRIVACY_PAGE, SETTINGS_PAGE } from "@/lib/settings-address";
import { Consents } from "./consents";
import { DataExport } from "./data-export";
import { PlannedDeletion } from "./planned-deletion";
import { Retention } from "./retention";
import { Section } from "./section";

/** What the user agreed to, how long data stays, and taking or removing all of it. */
export function PrivacyPage({ documents }: { documents: LegalDocuments }) {
  const consents = useConsents();
  const settings = useSettings();
  const deletion = useAccountDeletion();
  const planned = deletion.data?.deletion;
  const isLoading = useIsLoading(consents, settings, deletion, useDataExport());
  return (
    <div className="grid gap-10">
      <PageHeader back={{ href: SETTINGS_PAGE, label: "Pengaturan" }} title="Privasi dan data" about="Apa yang boleh dilakukan Iuno dengan datamu, dan cara membawanya atau menghapusnya." />
      <div className="grid max-w-[760px] gap-12">
        {isLoading ? <div role="status" aria-busy="true" className="grid gap-12"><span className="sr-only">Memuat privasi dan data…</span><Skeleton className="h-96 rounded-xl" /><Skeleton className="h-64 rounded-xl" /></div> : <>
          {planned && <PlannedDeletion deletion={planned} />}
          <Section title="Persetujuan" about="Setiap persetujuan bisa kamu cabut kapan saja, dan kamu berikan lagi nanti.">
            <Loaded query={consents} what="Persetujuan">{(data) => <Consents consents={data} documents={documents} />}</Loaded>
          </Section>
          <Section title="Masa simpan" about="Lewat dari ini, datanya terhapus sendiri. Transaksi, profil, tujuan, jurnal, dan rekomendasi tetap disimpan selama akunmu ada.">
            <Loaded query={settings} what="Masa simpan">{(data) => <Retention settings={data} />}</Loaded>
          </Section>
          <Section title="Ekspor data" about="Salinan untuk kamu simpan sendiri atau pindahkan ke tempat lain. Jurnal dan percakapan ikut, dalam bentuk yang bisa dibaca.">
            <DataExport next={PRIVACY_PAGE} />
          </Section>
          {deletion.data !== undefined && !planned && (
            <Section title="Hapus akun" about="Menghapus akunmu beserta semua datanya. Kamu punya 7 hari untuk membatalkannya.">
              <Button asChild variant="secondary" className="justify-self-start"><Link href={DELETE_ACCOUNT_PAGE}>Hapus akun…</Link></Button>
            </Section>
          )}
          {deletion.data === undefined && deletion.error !== null && (
            <Section title="Hapus akun"><div role="alert" className="flex flex-wrap items-center gap-4 text-sm"><p className="m-0">Belum bisa diperiksa. {describeApiError(deletion.error)}</p><Button variant="secondary" disabled={deletion.isFetching} onClick={() => void deletion.refetch()}>{deletion.isFetching ? "Memuat…" : "Coba lagi"}</Button></div></Section>
          )}
        </>}
      </div>
    </div>
  );
}

type Query<Data> = { data: Data | undefined; error: Error | null; isFetching: boolean; refetch: () => unknown };

function Loaded<Data>({ query: { data, error, isFetching, refetch }, what, children }: { query: Query<Data>; what: string; children: (data: Data) => React.ReactNode }) {
  if (data !== undefined) return children(data);
  return error !== null
    ? <ErrorState as="h3" title={`${what} belum dapat dimuat`} description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />
    : <div role="status" aria-busy="true"><span className="sr-only">Memuat {what.toLowerCase()}…</span><Skeleton className="h-64 rounded-xl" /></div>;
}

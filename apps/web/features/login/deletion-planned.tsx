"use client";

import { DateTime } from "@/components/data/values";
import { NightPage } from "@/components/night-page";
import { EmptyState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { loginPath } from "@/lib/auth/redirect";
import { readRememberedDeletion } from "@/lib/planned-deletion";
import { PRIVACY_PAGE } from "@/lib/settings-address";
import { useHydrated } from "@/lib/use-hydrated";

/** Says when everything goes, how to stop it, and the number that stays as the proof. */
export function DeletionPlanned() {
  const isHydrated = useHydrated();
  // Only this tab knows. Another one, or a later visit, gets the general answer.
  const deletion = isHydrated ? readRememberedDeletion() : null;
  return (
    <NightPage>
      <EmptyState
        as="h1"
        icon="clock"
        title="Penghapusan akunmu dijadwalkan"
        description={<>{deletion === null ? "Akunmu dihapus 7 hari setelah kamu memintanya." : <>Akunmu dan semua datanya dihapus pada <DateTime value={deletion.scheduledFor} />.</>} Sampai saat itu kamu masih bisa masuk dan membatalkannya. Semua perangkat sudah dikeluarkan, dan data Iuno di perangkat ini sudah dihapus.</>}
        action={(
          <div className="grid justify-items-center gap-6">
            {deletion !== null && <p className="m-0 max-w-[46ch] text-sm leading-relaxed text-muted-foreground">Nomor bukti penghapusanmu, kalau suatu saat kamu perlu menanyakannya: <span className="font-mono wrap-anywhere text-foreground">{deletion.id}</span></p>}
            {/* A new page load, because the session ended. */}
            <Button asChild variant="secondary"><a href={loginPath(PRIVACY_PAGE)}>Masuk untuk membatalkan</a></Button>
          </div>
        )}
      />
    </NightPage>
  );
}

"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "@/components/ui/toast";
import { isFormInProgress, watchForms } from "@/lib/form-in-progress";
import { instrumentKeys } from "@/lib/queries/instruments";
import { priceKeys } from "@/lib/queries/prices";
import { connectServiceWorker, removeServiceWorker, startNewVersion } from "@/lib/service-worker";

const LOOK_AGAIN_MS = 3000;

/** Lets Iuno open without a connection, and tells the user when a new version is ready. */
export function ServiceWorkerConnection() {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (process.env.NODE_ENV === "development") {
      removeServiceWorker().catch(() => undefined);
      return;
    }

    const isBusy = () => isFormInProgress() || queryClient.isMutating() > 0;
    let lookAgain: number | undefined;

    /** Never loads the page again by itself: only the user knows whether this is a good moment. */
    const offerUpdate = (description: string) => {
      toast.notice("Versi baru Iuno siap", description, {
        label: "Perbarui",
        onClick: (event) => {
          if (isBusy()) {
            event.preventDefault();
            offerUpdate("Simpan atau tutup dulu isianmu supaya tidak hilang, lalu perbarui.");
          } else void startNewVersion();
        },
      });
    };
    /** Not on top of a form that is being filled in. */
    const offerWhenFree = () => {
      window.clearInterval(lookAgain);
      if (isBusy()) lookAgain = window.setInterval(offerWhenFree, LOOK_AGAIN_MS);
      else offerUpdate("Halaman ini dimuat ulang saat kamu memperbarui.");
    };

    const stopWatching = watchForms();
    const disconnect = connectServiceWorker({
      onUpdate: offerWhenFree,
      onCatalogChanged: () => { for (const { all } of [instrumentKeys, priceKeys]) void queryClient.invalidateQueries({ queryKey: all }); },
    });
    return () => {
      window.clearInterval(lookAgain);
      stopWatching();
      disconnect();
    };
  }, [queryClient]);

  return null;
}

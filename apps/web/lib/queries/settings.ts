import type { ReplaceSettings, Settings } from "@iuno/contracts";
import { hashKey, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { isOutdated } from "@/lib/api/errors";
import { getSettings, saveSettings } from "@/lib/api/settings";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { useUnsavedChanges } from "@/lib/unsaved-changes";
import { aiKeys } from "./ai";
import { signalKeys } from "./behavior";

const queryKey = ["settings"] as const;

export const useSettings = () => useQuery({ queryKey, queryFn: getSettings });

/** Changes only what is in `changes`; the rest stays as it is in `settings`. */
export function useSaveSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ settings, changes, idempotencyKey }: { settings: Settings; changes: Partial<ReplaceSettings>; idempotencyKey: string }) =>
      saveSettings({ ...settings, ...changes }, idempotencyKey),
    onSuccess: (saved, { changes }) => {
      queryClient.setQueryData(queryKey, saved);
      return Promise.all(("behaviorSignals" in changes ? [signalKeys.all] : [aiKeys.usage, aiKeys.models]).map((affected) => queryClient.invalidateQueries({ queryKey: affected })));
    },
    // Changed from somewhere else: the next try starts from the newest ones.
    onError: () => queryClient.invalidateQueries({ queryKey }),
  });
}

const isSame = (left: unknown, right: unknown) => hashKey([left]) === hashKey([right]);

/**
 * What the user typed in one part of the settings, until it is saved. A change
 * of the same part from elsewhere is never replaced unnoticed: `isConflict`
 * says that it happened, and sending again replaces it.
 */
export function useSettingsDraft<Part extends Partial<ReplaceSettings>>(settings: Settings, pick: (settings: Settings) => Part) {
  const queryClient = useQueryClient();
  const save = useSaveSettings();
  const keyFor = useIdempotencyKey();
  const [draft, setDraft] = useState<{ values: Part; basis: Part } | null>(null);
  const [isConflict, setIsConflict] = useState(false);
  const saved = pick(settings);
  const isDirty = draft !== null && !isSame(draft.values, saved);
  useUnsavedChanges(isDirty);

  const showConflict = (latest: Part) => { setDraft((current) => current && { ...current, basis: latest }); setIsConflict(true); };

  return {
    values: draft?.values ?? saved,
    isDirty,
    isConflict,
    isSaving: save.isPending,
    error: save.error !== null && !isOutdated(save.error) ? save.error : null,
    change: (values: Part) => setDraft({ values, basis: draft?.basis ?? saved }),
    discard: () => { setDraft(null); setIsConflict(false); save.reset(); },
    submit: (onSaved: () => void) => {
      if (save.isPending || draft === null) return;
      if (!isSame(draft.basis, saved)) return showConflict(saved);
      setIsConflict(false);
      save.mutate({ settings, changes: draft.values, idempotencyKey: keyFor([settings.version, draft.values]) }, {
        onSuccess: () => { setDraft(null); onSaved(); },
        // The newest settings are there by now.
        onError: (error) => { if (isOutdated(error)) showConflict(pick(queryClient.getQueryData<Settings>(queryKey) ?? settings)); },
      });
    },
  };
}

import type { NotificationSettings, PushSubscription, ReplaceNotificationSettings } from "@iuno/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addPushSubscription, getNotificationSettings, getPushSubscriptions, removePushSubscription, saveNotificationSettings } from "@/lib/api/push";
import { findEndpoint, subscribeToPush, unsubscribeFromPush } from "@/lib/push";

const SETTINGS = ["notification-settings"] as const;
const DEVICES = ["push-devices"] as const;

export const useNotificationSettings = () => useQuery({ queryKey: SETTINGS, queryFn: getNotificationSettings });

export function useSaveNotificationSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ settings, input, idempotencyKey }: { settings: NotificationSettings; input: ReplaceNotificationSettings; idempotencyKey: string }) => saveNotificationSettings(settings, input, idempotencyKey),
    onSuccess: (saved) => queryClient.setQueryData(SETTINGS, saved),
    // Changed from somewhere else: the next try starts from the newest ones.
    onError: () => queryClient.invalidateQueries({ queryKey: SETTINGS }),
  });
}

/** The key of the server, this browser when it receives notifications, and the others that do. */
export type Devices = { publicKey: string | null; own: PushSubscription | null; others: PushSubscription[] };

async function getDevices(): Promise<Devices> {
  const { publicKey, items } = await getPushSubscriptions();
  const endpoint = publicKey === null ? null : await findEndpoint(publicKey);
  return { publicKey, own: items.find((item) => item.endpoint === endpoint) ?? null, others: items.filter((item) => item.endpoint !== endpoint) };
}

export const useDevices = () => useQuery({ queryKey: DEVICES, queryFn: getDevices });

export function useTurnOnDevice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (publicKey: string) => addPushSubscription(await subscribeToPush(publicKey), crypto.randomUUID()),
    onSettled: () => queryClient.invalidateQueries({ queryKey: DEVICES }),
  });
}

export function useTurnOffDevice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, isOwn }: { id: string; isOwn: boolean }) => {
      await removePushSubscription(id, crypto.randomUUID());
      if (isOwn) await unsubscribeFromPush();
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: DEVICES }),
  });
}

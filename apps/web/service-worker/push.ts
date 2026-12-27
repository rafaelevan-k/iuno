import type { NotificationType } from "@iuno/contracts";
import { PUSH_TEXTS } from "@iuno/domain/notifications";
import { listOf, notificationPage } from "@/lib/notification-address";

/** All that comes with a push: what kind of notification there is, and its ID. */
type Message = { category: NotificationType; notificationId: string };
/** What stays with it on the device until it is pressed. */
type Kept = { id: string | null; page: string };
/** Missing in the types, because not every browser has it. */
type WithRenotify = NotificationOptions & { renotify?: boolean };

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;
/** For a message of a newer server. A browser that shows nothing for a push takes the permission away. */
const UNKNOWN = { title: "Ada pemberitahuan baru", body: "Buka Iuno untuk melihatnya." };

/** Checked by hand: the contracts are too large for here. */
function readMessage(data: PushMessageData | null): Message | null {
  try {
    const { category, notificationId } = (data?.json() ?? {}) as Record<string, unknown>;
    return typeof category === "string" && Object.hasOwn(PUSH_TEXTS, category) && typeof notificationId === "string" && UUID.test(notificationId)
      ? { category: category as NotificationType, notificationId }
      : null;
  } catch {
    return null;
  }
}

/** Shows that there is a notification, in words that anybody may read, and opens it when it is pressed. */
export function setUpPush(worker: ServiceWorkerGlobalScope) {
  const { clients, registration } = worker;

  async function show(message: Message | null) {
    const tag = message?.category ?? "iuno";
    const id = message?.notificationId ?? null;
    // Several of a kind would all say the same, so they are shown as one that opens the list.
    const others = (await registration.getNotifications({ tag })).filter((shown) => (shown.data as Kept).id !== id);
    const kept: Kept = message === null ? { id, page: "/dashboard" }
      : others.length > 0 ? { id, page: listOf(message.category) }
      : { id, page: notificationPage(message.notificationId) };
    const { title, body } = message === null ? UNKNOWN : PUSH_TEXTS[message.category];
    const options: WithRenotify = { body, tag, data: kept, lang: "id", icon: "/icons/icon-192.png", badge: "/icons/badge-96.png", renotify: others.length > 0 };
    await registration.showNotification(title, options);
  }

  /** In a window of its own, unless it is open already: another page could have something in it that is not saved. */
  async function open(page: string) {
    const address = new URL(page, worker.location.origin).href;
    const opened = (await clients.matchAll({ type: "window" })).find(({ url }) => url === address);
    await (opened === undefined ? clients.openWindow(address) : opened.focus());
  }

  worker.addEventListener("push", (event) => { event.waitUntil(show(readMessage(event.data))); });
  worker.addEventListener("notificationclick", (event) => {
    event.notification.close();
    event.waitUntil(open((event.notification.data as Kept).page));
  });
}

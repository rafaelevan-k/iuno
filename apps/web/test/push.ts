import { NotificationSettingsSchema, CreatePushSubscriptionSchema, PushSubscriptionListSchema, PushSubscriptionSchema, PROBLEM_CODES, ReplaceNotificationSettingsSchema, type NotificationSettings, type PushSubscription as SavedSubscription } from "@iuno/contracts";
import { DEFAULT_QUIET_HOURS } from "@iuno/domain/notifications";
import { http, HttpResponse, type HttpHandler } from "msw";
import { vi } from "vitest";
import { fixture } from "./fixtures";
import { problem, readMutation, rejectMissingKey } from "./problems";
import { installServiceWorkerSupport } from "./service-worker";

/** Two keys of a server: 65 bytes, as base64url. */
export const PUBLIC_KEY = `B${"A".repeat(86)}`;
export const NEXT_PUBLIC_KEY = `B${"-".repeat(85)}8`;
export const endpointOf = (name: string) => `https://fcm.googleapis.com/fcm/send/${name}`;

const toBytes = (key: string) => Uint8Array.from(atob(key.replaceAll("-", "+").replaceAll("_", "/")), (character) => character.charCodeAt(0)).buffer;

/** Everything is off until the user turns something on. */
export const makeNotificationSettings = (overrides: Partial<NotificationSettings> = {}): NotificationSettings => fixture(NotificationSettingsSchema, {
  version: 0, push: { price_target: false, stale_price: false, review_due: false, decision_review_due: false }, quietHours: DEFAULT_QUIET_HOURS, updatedAt: null, ...overrides,
});
export const makeDevice = (name: string, overrides: Partial<SavedSubscription> = {}): SavedSubscription => fixture(PushSubscriptionSchema, {
  id: crypto.randomUUID(), endpoint: endpointOf(name), createdAt: "2026-12-20T03:00:00.000Z", lastSentAt: null, ...overrides,
});

export function pushHandlers({ settings = makeNotificationSettings(), publicKey = PUBLIC_KEY, devices = [] }: { settings?: NotificationSettings; publicKey?: string | null; devices?: SavedSubscription[] } = {}) {
  const state = { settings, devices: [...devices] };
  const handlers: HttpHandler[] = [
    http.get("*/v1/notification-settings", () => HttpResponse.json(state.settings)),
    http.put("*/v1/notification-settings", async ({ request }) => {
      const input = await readMutation(request, ReplaceNotificationSettingsSchema);
      if (input instanceof Response) return input;
      if (request.headers.get("If-Match") !== `"${state.settings.version}"`) return problem(request, 412, PROBLEM_CODES.preconditionFailed, "Changed since.");
      state.settings = makeNotificationSettings({ ...input, version: state.settings.version + 1, updatedAt: "2026-12-23T03:00:00.000Z" });
      return HttpResponse.json(state.settings);
    }),
    http.get("*/v1/push-subscriptions", () => HttpResponse.json(fixture(PushSubscriptionListSchema, { publicKey, items: state.devices }))),
    http.post("*/v1/push-subscriptions", async ({ request }) => {
      const input = await readMutation(request, CreatePushSubscriptionSchema);
      if (input instanceof Response) return input;
      const device = { ...makeDevice("new"), endpoint: input.endpoint };
      state.devices.push(device);
      return HttpResponse.json(device, { status: 201 });
    }),
    http.delete("*/v1/push-subscriptions/:id", ({ request, params }) => {
      const rejected = rejectMissingKey(request);
      if (rejected) return rejected;
      state.devices = state.devices.filter(({ id }) => id !== params.id);
      return new HttpResponse(null, { status: 204 });
    }),
  ];
  return { state, handlers };
}

type Browser = {
  permission?: NotificationPermission;
  /** What the user answers when the browser asks. "default" is closing the question. */
  answer?: NotificationPermission;
  /** It receives notifications already, made for this key of the server. */
  subscribed?: { endpoint: string; key: string };
};

/** Stands in for a browser that can receive notifications. jsdom cannot. */
export function installPushSupport({ permission = "default", answer = "granted", subscribed }: Browser = {}) {
  let count = 0;
  const make = (endpoint: string, key: string) => ({
    endpoint,
    options: { userVisibleOnly: true, applicationServerKey: toBytes(key) },
    toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) } }),
    unsubscribe: vi.fn(async () => { browser.subscription = null; return true; }),
  });
  const browser = {
    permission,
    subscription: subscribed ? make(subscribed.endpoint, subscribed.key) : null,
    requestPermission: vi.fn(async () => {
      if (browser.permission === "default") browser.permission = answer;
      return browser.permission;
    }),
    subscribe: vi.fn(async ({ applicationServerKey }: { applicationServerKey: string }) => browser.subscription ??= make(endpointOf(`own-${count += 1}`), applicationServerKey)),
    /** The user changed it in the settings of the browser, and comes back. */
    changePermission(next: NotificationPermission) {
      browser.permission = next;
      window.dispatchEvent(new Event("focus"));
    },
    remove() {
      vi.unstubAllGlobals();
      serviceWorker.remove();
    },
  };
  const serviceWorker = installServiceWorkerSupport();
  Object.assign(serviceWorker.registration, { pushManager: { getSubscription: async () => browser.subscription, subscribe: browser.subscribe } });
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", class {
    static get permission() { return browser.permission; }
    static requestPermission = browser.requestPermission;
  });
  return browser;
}

import { PROBLEM_CODES } from "@iuno/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse, type HttpHandler } from "msw";
import { afterEach, describe, expect, it } from "vitest";
import { Toaster } from "@/components/ui/toast";
import { expectNoAxeViolations } from "@/test/axe";
import { problem } from "@/test/problems";
import { endpointOf, installPushSupport, makeDevice, makeNotificationSettings, NEXT_PUBLIC_KEY, PUBLIC_KEY, pushHandlers } from "@/test/push";
import { renderPage } from "@/test/render";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import { describeNotifications, NotificationSettingsPage } from "./notifications-page";

const ALL_ON = { price_target: true, stale_price: true, review_due: true, decision_review_due: true };
const requests = recordRequests();
let browser: ReturnType<typeof installPushSupport> | null = null;
afterEach(() => {
  browser?.remove();
  browser = null;
  Reflect.deleteProperty(navigator, "standalone");
});

function open({ browser: support, ...api }: { browser?: Parameters<typeof installPushSupport>[0] | null } & Parameters<typeof pushHandlers>[0] = {}, exceptions: HttpHandler[] = []) {
  if (support !== null) browser = installPushSupport(support);
  const { state, handlers } = pushHandlers(api);
  server.use(...exceptions, ...handlers);
  return { state, user: userEvent.setup(), ...renderPage(<><NotificationSettingsPage /><Toaster /></>) };
}
const device = async (title: string) => {
  await screen.findByRole("heading", { level: 3, name: title });
  return within(screen.getByRole("region", { name: "Perangkat ini" }));
};
const ACTIVATE = { name: "Aktifkan di sini" };
const switchOf = (name: string) => screen.findByRole("switch", { name });
const isAppleDevice = (standalone: boolean) => Object.defineProperty(navigator, "standalone", { configurable: true, value: standalone });

describe("notifications on this device", () => {
  it("ask for permission only after the button was pressed, and then subscribe", async () => {
    const { state, user, container } = open({ settings: makeNotificationSettings({ push: ALL_ON }) });
    const card = await device("Notifikasi belum aktif di sini");
    expect(browser?.requestPermission).not.toHaveBeenCalled();
    await expectNoAxeViolations(container);

    await user.click(card.getByRole("button", ACTIVATE));
    expect(await device("Notifikasi aktif")).toBeDefined();
    expect(browser?.subscribe).toHaveBeenCalledExactlyOnceWith({ userVisibleOnly: true, applicationServerKey: PUBLIC_KEY });
    expect(state.devices.map(({ endpoint }) => endpoint)).toEqual([endpointOf("own-1")]);
    expect(requests.sent).toMatchObject([{ method: "POST", body: { endpoint: endpointOf("own-1"), keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) } } }]);
    expect(card.getByText("Belum ada yang dikirim ke sini.")).toBeVisible();
    await expectNoAxeViolations(container);
  });

  it("say what to do when the question was closed without an answer", async () => {
    const { user } = open({ browser: { answer: "default" } });
    await user.click((await device("Notifikasi belum aktif di sini")).getByRole("button", ACTIVATE));
    expect(await screen.findByText(/Tekan lagi, lalu pilih Izinkan/)).toBeVisible();
    expect(browser?.subscribe).not.toHaveBeenCalled();
    expect(requests.sent).toEqual([]);
  });

  it("explain how to undo a no, and notice when the user did", async () => {
    const { user, container } = open({ browser: { answer: "denied" } });
    await user.click((await device("Notifikasi belum aktif di sini")).getByRole("button", ACTIVATE));
    const card = await device("Izinnya diblokir di browser ini");
    expect(card.getByText(/Klik ikon di sebelah kiri alamat/)).toBeVisible();
    expect(card.queryByRole("button")).toBeNull();
    expect(requests.sent).toEqual([]);
    await expectNoAxeViolations(container);

    browser?.changePermission("granted");
    await user.click((await device("Notifikasi belum aktif di sini")).getByRole("button", ACTIVATE));
    await device("Notifikasi aktif");
  });

  it("are not called active once the permission is gone", async () => {
    open({ browser: { permission: "granted", subscribed: { endpoint: endpointOf("mine"), key: PUBLIC_KEY } }, devices: [makeDevice("mine")] });
    await device("Notifikasi aktif");
    browser?.changePermission("denied");
    await device("Izinnya diblokir di browser ini");
  });

  it("need Iuno on the home screen of an iPhone or iPad", async () => {
    isAppleDevice(false);
    const { user } = open({ browser: null });
    const card = await device("Pasang Iuno dulu");
    expect(card.queryByRole("button", ACTIVATE)).toBeNull();
    await user.click(card.getByRole("button", { name: "Lihat caranya" }));
    expect(await screen.findByRole("dialog", { name: "Pasang Iuno di iPhone atau iPad" })).toBeVisible();
  });

  it("need a newer iOS when the installed app cannot show them", async () => {
    isAppleDevice(true);
    open({ browser: null });
    expect((await device("Browser ini belum mendukung notifikasi")).getByText(/iOS 16\.4/)).toBeVisible();
  });

  it("point a blocked iPhone to its own settings", async () => {
    isAppleDevice(true);
    open({ browser: { permission: "denied" } });
    expect((await device("Izinnya diblokir di browser ini")).getByText(/Buka Pengaturan di perangkatmu/)).toBeVisible();
  });

  it("name browsers that can show them when this one cannot", async () => {
    const { container } = open({ browser: null });
    expect((await device("Browser ini belum mendukung notifikasi")).getByText(/Chrome, Edge, Firefox, atau Safari/)).toBeVisible();
    await expectNoAxeViolations(container);
  });

  it("cannot be turned on while the server has no key", async () => {
    open({ publicKey: null });
    const card = await device("Server belum siap mengirim");
    expect(card.queryByRole("button")).toBeNull();
    expect(card.getByText("pnpm push:create-key")).toBeVisible();
  });

  it("can be turned off, here and at the server", async () => {
    const { state, user } = open({ browser: { permission: "granted", subscribed: { endpoint: endpointOf("mine"), key: PUBLIC_KEY } }, devices: [makeDevice("mine", { lastSentAt: "2026-12-22T03:00:00.000Z" })], settings: makeNotificationSettings({ push: ALL_ON }) });
    const card = await device("Notifikasi aktif");
    expect(card.getByText(/^Terakhir dikirimi/)).toHaveTextContent("Terakhir dikirimi 22 Des 2026, 10.00 WIB.");
    await user.click(card.getByRole("button", { name: "Matikan di sini" }));
    await device("Notifikasi belum aktif di sini");
    expect(card.getByRole("button", ACTIVATE)).toHaveFocus();
    expect(browser?.subscription).toBeNull();
    expect(state.devices).toEqual([]);
  });

  it("stay on when the server could not be told", async () => {
    const { user } = open({ browser: { permission: "granted", subscribed: { endpoint: endpointOf("mine"), key: PUBLIC_KEY } }, devices: [makeDevice("mine")] });
    server.use(http.delete("*/v1/push-subscriptions/:id", () => HttpResponse.error()));
    await user.click((await device("Notifikasi aktif")).getByRole("button", { name: "Matikan di sini" }));
    expect(await screen.findByText("Notifikasi masih aktif")).toBeVisible();
    expect(browser?.subscription).not.toBeNull();
    await device("Notifikasi aktif");
  });

  it("are set up again when the server has another key", async () => {
    const { state, user } = open({ publicKey: NEXT_PUBLIC_KEY, browser: { permission: "granted", subscribed: { endpoint: endpointOf("old"), key: PUBLIC_KEY } }, devices: [makeDevice("old")] });
    await user.click((await device("Notifikasi belum aktif di sini")).getByRole("button", ACTIVATE));
    await device("Notifikasi aktif");
    expect(browser?.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: NEXT_PUBLIC_KEY });
    expect(state.devices.at(-1)?.endpoint).toBe(endpointOf("own-1"));
  });

  it("are recognized with the same key", async () => {
    open({ publicKey: NEXT_PUBLIC_KEY, browser: { permission: "granted", subscribed: { endpoint: endpointOf("mine"), key: NEXT_PUBLIC_KEY } }, devices: [makeDevice("mine")] });
    await device("Notifikasi aktif");
  });

  it("are not active when only the browser knows about them", async () => {
    open({ browser: { permission: "granted", subscribed: { endpoint: endpointOf("forgotten"), key: PUBLIC_KEY } } });
    await device("Notifikasi belum aktif di sini");
  });

  it("say what happened when the push service of the browser cannot be used", async () => {
    const { user } = open();
    browser?.subscribe.mockRejectedValueOnce(new DOMException("Registration failed", "AbortError"));
    await user.click((await device("Notifikasi belum aktif di sini")).getByRole("button", ACTIVATE));
    expect(await screen.findByText(/Browser ini belum bisa memakai layanan notifikasinya/)).toBeVisible();
    expect(requests.sent).toEqual([]);
  });

  it.each([
    [400, PROBLEM_CODES.validationError, /layanan notifikasi yang belum didukung Iuno/],
    [503, PROBLEM_CODES.serviceUnavailable, /sedang tidak tersedia/],
  ])("say why the server refused it: %s", async (status, code, reason) => {
    const { user } = open();
    server.use(http.post("*/v1/push-subscriptions", ({ request }) => problem(request, status, code, "Refused.")));
    await user.click((await device("Notifikasi belum aktif di sini")).getByRole("button", ACTIVATE));
    expect(await screen.findByText(reason)).toBeVisible();
    await device("Notifikasi belum aktif di sini");
  });

  it("say that nothing is chosen yet", async () => {
    open({ browser: { permission: "granted", subscribed: { endpoint: endpointOf("mine"), key: PUBLIC_KEY } }, devices: [makeDevice("mine")] });
    expect(await screen.findByText(/Belum ada jenis yang dipilih/)).toBeVisible();
  });
});

describe("which reminders are sent", () => {
  it("is chosen by type, and saved at once", async () => {
    const { state, user } = open();
    await user.click(await switchOf("Target harga tercapai"));
    await waitFor(() => expect(state.settings.version).toBe(1));
    await user.click(await switchOf("Jadwal meninjau keputusan"));
    await waitFor(() => expect(state.settings.version).toBe(2));
    expect(state.settings.push).toEqual({ price_target: true, stale_price: false, review_due: false, decision_review_due: true });
    expect(await switchOf("Target harga tercapai")).toBeChecked();
    expect(await switchOf("Harga perlu diperbarui")).not.toBeChecked();
    expect(requests.sent.map(({ ifMatch }) => ifMatch)).toEqual(['"0"', '"1"']);
  });

  it("goes back when it was not saved, and starts from what another device chose", async () => {
    const { state, user } = open();
    await switchOf("Target harga tercapai");
    state.settings = makeNotificationSettings({ version: 4, push: { ...ALL_ON, price_target: false } });
    await user.click(await switchOf("Target harga tercapai"));
    expect(await screen.findByText("Belum tersimpan")).toBeVisible();
    expect(await switchOf("Target harga tercapai")).not.toBeChecked();
    await waitFor(async () => expect(await switchOf("Harga perlu diperbarui")).toBeChecked());
    await user.click(await switchOf("Target harga tercapai"));
    await waitFor(() => expect(state.settings).toMatchObject({ version: 5, push: ALL_ON }));
  });
});

describe("quiet hours", () => {
  it("can be moved", async () => {
    const { state, user } = open();
    await user.clear(await screen.findByLabelText("Mulai (WIB)"));
    await user.type(screen.getByLabelText("Mulai (WIB)"), "21:30");
    await user.click(screen.getByRole("button", { name: "Simpan jam" }));
    expect(await screen.findByText("Jam tenang tersimpan")).toBeVisible();
    expect(state.settings.quietHours).toEqual({ start: "21:30", end: "07:00" });
    expect(screen.getByRole("button", { name: "Simpan jam" })).toHaveFocus();
  });

  it("need a beginning and another end", async () => {
    const { user } = open();
    const [start, end] = [await screen.findByLabelText("Mulai (WIB)"), screen.getByLabelText("Selesai (WIB)")];
    await user.clear(end);
    await user.type(end, "22:00");
    await user.click(screen.getByRole("button", { name: "Simpan jam" }));
    expect(end).toHaveAccessibleDescription("Jam selesai harus berbeda dari jam mulai.");
    expect(end).toHaveFocus();
    await user.clear(start);
    await user.click(screen.getByRole("button", { name: "Simpan jam" }));
    expect(start).toHaveAccessibleDescription("Isi jam mulai.");
    expect(start).toHaveFocus();
    expect(requests.sent).toEqual([]);
  });

  it("can be turned off, and come back as they were at first", async () => {
    const { state, user } = open();
    await user.click(await switchOf("Pakai jam tenang"));
    await waitFor(() => expect(state.settings.quietHours).toBeNull());
    expect(screen.queryByLabelText("Mulai (WIB)")).toBeNull();
    await user.click(await switchOf("Pakai jam tenang"));
    await waitFor(() => expect(state.settings.quietHours).toEqual({ start: "22:00", end: "07:00" }));
    expect(await screen.findByLabelText("Mulai (WIB)")).toHaveValue("22:00");
  });
});

describe("other devices", () => {
  it("are listed apart from this one, and can be removed", async () => {
    const other = { ...makeDevice("other"), endpoint: "https://updates.push.services.mozilla.com/wpush/v2/other" };
    const { state, user, container } = open({ browser: { permission: "granted", subscribed: { endpoint: endpointOf("mine"), key: PUBLIC_KEY } }, devices: [makeDevice("mine"), other] });
    const others = within(await screen.findByRole("region", { name: "Perangkat lain" }));
    expect(others.getAllByRole("listitem")).toHaveLength(1);
    expect(others.getByRole("listitem")).toHaveTextContent("FirefoxAktif sejak 20 Des 2026, 10.00 WIB.");
    await expectNoAxeViolations(container);

    await user.click(others.getByRole("button", { name: "Matikan Firefox" }));
    expect(await screen.findByText("Perangkat itu tidak dikirimi lagi")).toBeVisible();
    expect(screen.queryByRole("region", { name: "Perangkat lain" })).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(state.devices.map(({ endpoint }) => endpoint)).toEqual([endpointOf("mine")]);
    expect(browser?.subscription).not.toBeNull();
  });
});

it("can be loaded again after it failed", async () => {
  let isDown = true;
  const { user } = open({}, [http.get("*/v1/push-subscriptions", ({ request }) => isDown ? problem(request, 400, PROBLEM_CODES.validationError, "Refused.") : undefined)]);
  expect(await screen.findByText("Pengaturan notifikasi belum dapat dimuat")).toBeVisible();
  isDown = false;
  await user.click(screen.getByRole("button", { name: "Coba lagi" }));
  await device("Notifikasi belum aktif di sini");
});

it.each([
  [makeNotificationSettings(), "Semua jenis masih mati. Pengingat hanya muncul di dalam Iuno."],
  [makeNotificationSettings({ push: { ...ALL_ON, stale_price: false } }), "3 dari 4 jenis menyala, jam tenang 22.00-07.00 WIB."],
  [makeNotificationSettings({ push: ALL_ON, quietHours: null }), "4 dari 4 jenis menyala, tanpa jam tenang."],
])("is told in one line on the settings page", (settings, line) => {
  expect(describeNotifications(settings)).toBe(line);
});

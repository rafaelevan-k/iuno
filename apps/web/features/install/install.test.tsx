import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast, Toaster } from "@/components/ui/toast";
import { Settings } from "@/features/settings/settings";
import { assistantHandlers } from "@/test/assistant-handlers";
import { authHandlers } from "@/test/auth-handlers";
import { expectNoAxeViolations } from "@/test/axe";
import { baseline, deposit, emptySummary, moneyMarketFund, summary } from "@/test/fixtures";
import { makeGoal } from "@/test/goal-handlers";
import { ledgerHandlers } from "@/test/handlers";
import { onboardingHandlers } from "@/test/onboarding-handlers";
import { renderPage } from "@/test/render";
import { recordRequests } from "@/test/requests";
import { answerAll, assess } from "@/test/risk-profile-handlers";
import { server } from "@/test/server";
import { InstallInvitation } from "./install-invitation";

const requests = recordRequests();
const invitation = () => screen.findByRole("region", { name: "Pasang Iuno di perangkat ini" });
const noInvitation = () => expect(screen.queryByRole("region", { name: "Pasang Iuno di perangkat ini" })).not.toBeInTheDocument();

function Page() {
  const heading = useRef<HTMLHeadingElement>(null);
  return <><h1 ref={heading} tabIndex={-1}>Ringkasan</h1><InstallInvitation onRefused={() => heading.current?.focus()} /><Toaster /></>;
}

async function open({ inUse = true, finished = true, page = <Page /> } = {}) {
  server.use(
    ...onboardingHandlers(finished ? { consents: ["privacy_notice", "disclaimer"], baseline, assessment: assess(answerAll(1)), goals: [makeGoal()], completed: true } : {}).handlers,
    ...ledgerHandlers({ summary: inUse ? summary : emptySummary, transactions: inUse ? [deposit] : [], instruments: [moneyMarketFund] }),
    ...assistantHandlers().handlers,
    ...authHandlers({ signedIn: true }).handlers,
  );
  renderPage(page);
  if (page.type === Page) await waitFor(() => expect(requests.loaded).toEqual(expect.arrayContaining([expect.stringMatching(/onboarding$/), expect.stringMatching(/summary$/)])));
  return userEvent.setup();
}

/** What Chrome and Edge do when Iuno can be installed. */
function offer(outcome: "accepted" | "dismissed" = "accepted") {
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt: vi.fn(() => Promise.resolve({ outcome })) });
  act(() => { window.dispatchEvent(event); });
  return event;
}
const onIphone = (standalone = false) => Object.defineProperty(navigator, "standalone", { configurable: true, value: standalone });

beforeEach(() => { localStorage.clear(); });
afterEach(() => {
  act(() => {
    window.dispatchEvent(new Event("appinstalled")); // Forgets the offer.
    toast.dismiss();
  });
  Reflect.deleteProperty(navigator, "standalone");
  vi.restoreAllMocks();
});

describe("the invitation to install", () => {
  it("lets the browser ask, and goes away after that", async () => {
    // The browser can offer it before the page is there.
    const event = offer();
    const user = await open();
    const region = await invitation();
    await expectNoAxeViolations(region);
    // Otherwise Chrome shows a bar of its own.
    expect(event.defaultPrevented).toBe(true);
    await user.click(within(region).getByRole("button", { name: "Pasang" }));
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(await screen.findByText("Iuno sedang dipasang")).toBeVisible();
    noInvitation();
  });

  it("says nothing when the user changes their mind in the dialog of the browser", async () => {
    offer("dismissed");
    const user = await open();
    await user.click(within(await invitation()).getByRole("button", { name: "Pasang" }));
    await waitFor(noInvitation);
    expect(screen.queryByText("Iuno sedang dipasang")).not.toBeInTheDocument();
    // The browser may offer it again later; nobody refused it for good.
    offer();
    expect(await invitation()).toBeVisible();
  });

  it("points to the menu of the browser when it cannot ask", async () => {
    offer().prompt.mockRejectedValue(new DOMException("No", "NotAllowedError"));
    const user = await open();
    await user.click(within(await invitation()).getByRole("button", { name: "Pasang" }));
    expect(await screen.findByText("Coba pasang dari menu browsermu.")).toBeVisible();
  });

  it("stays away for good once refused, and says where to find it", async () => {
    offer();
    const user = await open();
    await user.click(within(await invitation()).getByRole("button", { name: "Tidak, terima kasih" }));
    noInvitation();
    expect(screen.getByRole("heading", { name: "Ringkasan" })).toHaveFocus();
    expect(await screen.findByText("Iuno tetap bisa dipasang dari Pengaturan.")).toBeVisible();
    offer();
    noInvitation();
    expect(localStorage.getItem("iuno:install-refused")).toBe("1");
  });

  it.each([["before anything is recorded", { inUse: false }], ["during the onboarding", { finished: false }]])("does not disturb %s", async (_when, world) => {
    offer();
    await open(world);
    await act(() => new Promise((resolve) => { setTimeout(resolve, 100); }));
    noInvitation();
  });

  it("does not come up where Iuno cannot be installed, or already is", async () => {
    await open();
    await act(() => new Promise((resolve) => { setTimeout(resolve, 100); }));
    noInvitation();
    vi.spyOn(window, "matchMedia").mockImplementation((media) => Object.assign(new EventTarget(), { media, matches: media === "(display-mode: standalone)", onchange: null, addListener() {}, removeListener() {} }));
    offer();
    noInvitation();
  });

  it("explains the steps on an iPhone, where only the user can do it", async () => {
    onIphone();
    const user = await open();
    await user.click(within(await invitation()).getByRole("button", { name: "Lihat caranya" }));
    const dialog = screen.getByRole("dialog", { name: "Pasang Iuno di iPhone atau iPad" });
    expect(within(dialog).getAllByRole("listitem").map((step) => step.querySelector("p")?.textContent)).toEqual(["Ketuk Bagikan ", "Pilih Tambahkan ke Layar Utama", "Ketuk Tambah"]);
    await expectNoAxeViolations(dialog);
    await user.keyboard("{Escape}");
    expect(within(await invitation()).getByRole("button", { name: "Lihat caranya" })).toHaveFocus();
  });

  it("knows on an iPhone when it was opened from the home screen", async () => {
    onIphone(true);
    await open();
    await act(() => new Promise((resolve) => { setTimeout(resolve, 100); }));
    noInvitation();
  });
});

it("can still be installed from the settings after the invitation was refused", async () => {
  localStorage.setItem("iuno:install-refused", "1");
  const event = offer();
  const user = await open({ page: <Settings /> });
  const device = await screen.findByRole("region", { name: "Perangkat ini" });
  await user.click(within(device).getByRole("button", { name: "Pasang" }));
  expect(event.prompt).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.queryByRole("region", { name: "Perangkat ini" })).not.toBeInTheDocument());
});

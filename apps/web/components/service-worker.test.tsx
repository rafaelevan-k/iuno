import { useMutation, useQuery } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toast, Toaster } from "@/components/ui/toast";
import { instrumentKeys } from "@/lib/queries/instruments";
import { reloadPage } from "@/lib/reload";
import { expectNoAxeViolations } from "@/test/axe";
import { renderPage } from "@/test/render";
import { installServiceWorkerSupport } from "@/test/service-worker";
import { ServiceWorkerConnection } from "./service-worker";

vi.mock("@/lib/reload", () => ({ reloadPage: vi.fn() }));
const reload = vi.mocked(reloadPage);

let browser: ReturnType<typeof installServiceWorkerSupport>;
const save = vi.fn(async () => undefined as void);
const load = vi.fn(async () => "instruments");

function Page() {
  useQuery({ queryKey: instrumentKeys.active(), queryFn: load });
  const saving = useMutation({ mutationFn: save });
  return <form onSubmit={(event) => { event.preventDefault(); saving.mutate(); }}><label>Nominal <input /></label><button>Simpan</button></form>;
}

const open = async () => {
  const view = renderPage(<><Page /><ServiceWorkerConnection /><Toaster /></>);
  await waitFor(() => expect(browser.container.register).toHaveBeenCalledWith("/sw.js", { updateViaCache: "none" }));
  await waitFor(() => expect(load).toHaveBeenCalled());
  return { user: userEvent.setup(), ...view };
};
const notice = () => screen.queryByText("Versi baru Iuno siap");
const expectNoNotice = () => expect(screen.findByText("Versi baru Iuno siap", undefined, { timeout: 400 })).rejects.toThrow();
const update = () => screen.getByRole("button", { name: "Perbarui" });

beforeEach(() => { browser = installServiceWorkerSupport(); });
afterEach(() => {
  act(() => { toast.dismiss(); });
  browser.remove();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it("offers a new version, and loads the page with it when the user agrees", async () => {
  const { user, container } = await open();
  expect(notice()).toBeNull();
  const version = await browser.release();
  await waitFor(() => expect(notice()).toBeVisible());
  await expectNoAxeViolations(container);
  expect(reload).not.toHaveBeenCalled();
  expect(version.received).toEqual([]);

  await user.click(update());
  await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  expect(version.received).toEqual(["SKIP_WAITING"]);
});

it("offers it again at the next visit", async () => {
  await browser.release();
  await open();
  await waitFor(() => expect(notice()).toBeVisible());
});

it("says nothing about the first version, which replaces nothing", async () => {
  browser.remove();
  browser = installServiceWorkerSupport({ isFirstVisit: true });
  await open();
  await browser.release();
  await expectNoNotice();
});

it("only loads the page again when another tab let the new version in", async () => {
  const { user } = await open();
  const version = await browser.release();
  await waitFor(() => expect(notice()).toBeVisible());
  browser.startWaiting();
  expect(reload).not.toHaveBeenCalled();
  await user.click(update());
  await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  expect(version.received).toEqual([]);
});

it("waits until a form is sent before it says anything", async () => {
  const { user } = await open();
  await user.type(screen.getByLabelText("Nominal"), "150000");
  await browser.release();
  await expectNoNotice();
  await user.click(screen.getByRole("button", { name: "Simpan" }));
  await waitFor(() => expect(notice()).toBeVisible());
});

it("does not throw away a form that was started after the notice", async () => {
  const { user } = await open();
  await browser.release();
  await waitFor(() => expect(notice()).toBeVisible());
  await user.type(screen.getByLabelText("Nominal"), "150000");
  await user.click(update());
  expect(await screen.findByText(/Simpan atau tutup dulu isianmu/)).toBeVisible();
  expect(reload).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Simpan" }));
  await user.click(update());
  await waitFor(() => expect(reload).toHaveBeenCalledOnce());
});

it("does not load the page again while something is being saved", async () => {
  let finish = () => {};
  save.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
  const { user } = await open();
  await browser.release();
  await waitFor(() => expect(notice()).toBeVisible());
  await user.click(screen.getByRole("button", { name: "Simpan" }));
  await user.click(update());
  expect(reload).not.toHaveBeenCalled();
  await act(async () => finish());
  await user.click(update());
  await waitFor(() => expect(reload).toHaveBeenCalledOnce());
});

it("asks to store the app again, because signing out removed it", async () => {
  await open();
  await waitFor(() => expect(browser.registration.active?.received).toEqual(["FILL_SHELL"]));
});

it("loads the catalog again when the copy on the device was outdated", async () => {
  await open();
  expect(load).toHaveBeenCalledOnce();
  await browser.tell("CATALOG_CHANGED");
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
});

it("looks for a new version when the user comes back after an hour, not every time", async () => {
  await open();
  const comeBack = () => act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  await comeBack();
  expect(browser.registration.update).not.toHaveBeenCalled();
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61 * 60 * 1000 });
  await comeBack();
  await comeBack();
  expect(browser.registration.update).toHaveBeenCalledOnce();
});

it("works in a browser without service workers", () => {
  browser.remove();
  renderPage(<ServiceWorkerConnection />);
});

it("removes the worker of an earlier build while developing", async () => {
  vi.stubEnv("NODE_ENV", "development");
  renderPage(<ServiceWorkerConnection />);
  await waitFor(() => expect(browser.registration.unregister).toHaveBeenCalled());
  expect(browser.container.register).not.toHaveBeenCalled();
});

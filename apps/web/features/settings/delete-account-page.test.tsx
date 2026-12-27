import "fake-indexeddb/auto";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DeletionNote } from "@/components/app-shell/deletion-note";
import { DeletionPlanned } from "@/features/login/deletion-planned";
import { leaveFor } from "@/lib/auth/leave";
import { database } from "@/lib/offline/device";
import { countUnsent } from "@/lib/offline/queue";
import { forgetEverything, keepSnapshot } from "@/lib/offline/store";
import { authHandlers } from "@/test/auth-handlers";
import { expectNoAxeViolations } from "@/test/axe";
import { DELETION, privacyHandlers, READY } from "@/test/privacy-handlers";
import { depositOf, leaveChange, prepareDevice } from "@/test/queue";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { DeleteAccountPage } from "./delete-account-page";

vi.mock("@/lib/auth/leave");
beforeEach(() => vi.mocked(leaveFor).mockClear());
afterEach(() => { window.sessionStorage.clear(); return forgetEverything(); });

function start(options: Parameters<typeof privacyHandlers>[0] = {}) {
  window.history.replaceState(null, "", "/settings/privacy/delete-account");
  const { state, handlers } = privacyHandlers(options);
  server.use(...handlers, ...authHandlers({ signedIn: true }).handlers);
  return { state, user: userEvent.setup(), ...renderPage(<DeleteAccountPage />) };
}
const phrase = () => screen.findByRole("textbox", { name: "Ketik HAPUS AKUN untuk melanjutkan" });
const ask = () => screen.getByRole("button", { name: "Hapus akunku 7 hari lagi" });

it("explains what goes and what stays, and offers a copy first", async () => {
  const { container } = start({ export: READY });
  expect(await screen.findByRole("region", { name: "Yang dihapus" })).toHaveTextContent("Jurnal dan percakapan dengan Assistant");
  expect(screen.getByRole("region", { name: "Yang tersisa" })).toHaveTextContent("Cadangan database, sampai pengelola server menghapusnya");
  expect(await within(screen.getByRole("region", { name: "Simpan salinannya dulu" })).findByRole("button", { name: "Unduh ZIP" })).toBeVisible();
  await phrase();
  await expectNoAxeViolations(container);
});

it("does nothing until the words are typed", async () => {
  const { state, user } = start();
  await phrase();
  await user.click(ask());
  expect(await phrase()).toHaveAccessibleDescription("Yang kamu ketik belum sama dengan HAPUS AKUN.");
  expect(await phrase()).toHaveFocus();
  await user.type(await phrase(), "hapus{Enter}");
  expect(await phrase()).toBeInvalid();
  expect(state.deletion).toBeNull();
});

it("plans it, clears this device, and shows when it happens and the proof", async () => {
  await prepareDevice();
  await keepSnapshot("[\"portfolio\"]", { value: "1" });
  await leaveChange({ entity: "transaction", data: depositOf("150000") });
  const { state, user, unmount } = start();
  expect(await screen.findByText(/^1 perubahan di perangkat ini belum terkirim dan langsung hilang/)).toBeVisible();
  await user.type(await phrase(), "hapus akun{Enter}");
  await waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith("/account-deletion"));
  expect(state).toMatchObject({ deletion: DELETION, isSignedIn: false });
  expect(await countUnsent()).toBe(0);
  expect(await database.snapshots.count()).toBe(0);
  expect(await database.owner.count()).toBe(0);

  unmount();
  const { container } = renderPage(<DeletionPlanned />, { landmark: false });
  expect(await screen.findByText(DELETION.id)).toBeVisible();
  expect(screen.getByText(/^Akunmu dan semua datanya dihapus pada/)).toHaveTextContent("3 Jan 2027, 10.00 WIB");
  expect(screen.getByRole("link", { name: "Masuk untuk membatalkan" })).toHaveAttribute("href", "/login?next=%2Fsettings%2Fprivacy");
  await expectNoAxeViolations(container);
});

it("asks for a new sign-in before anything is typed", async () => {
  const { state, user } = start({ isOld: true });
  expect(await screen.findByText(/^Kamu masuk lebih dari 10 menit yang lalu/)).toBeVisible();
  expect(screen.queryByRole("textbox")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Masuk lagi" }));
  await waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith("/login?next=%2Fsettings%2Fprivacy%2Fdelete-account&again=1"));
  expect(state.deletion).toBeNull();
});

it("asks for one, too, when the sign-in became too old while the page was open", async () => {
  await prepareDevice();
  await keepSnapshot("[\"portfolio\"]", { value: "1" });
  const { state, user } = start();
  await phrase();
  state.isOld = true;
  await user.type(await phrase(), "HAPUS AKUN{Enter}");
  expect(await screen.findByText(/^Kamu masuk lebih dari 10 menit yang lalu/)).toBeVisible();
  expect(state.deletion).toBeNull();
  // Nothing was planned, so nothing is cleared.
  expect(await database.snapshots.count()).toBe(1);
  expect(leaveFor).not.toHaveBeenCalled();
});

it("shows the plan instead when there is one, and can call it off", async () => {
  const { state, user } = start({ deletion: DELETION, isOld: true });
  await user.click(await screen.findByRole("button", { name: "Batalkan penghapusan" }));
  expect(await screen.findByRole("region", { name: "Yang dihapus" })).toBeVisible();
  expect(state.deletion).toBeNull();
});

it("says something general to whoever opens the last page without asking for it", () => {
  renderPage(<DeletionPlanned />, { landmark: false });
  expect(screen.getByText(/^Akunmu dihapus 7 hari setelah kamu memintanya/)).toBeVisible();
});

it("reminds on every page but the one where it can be called off", async () => {
  server.use(...privacyHandlers({ deletion: DELETION }).handlers);
  const { unmount } = renderPage(<DeletionNote pathname="/dashboard" />);
  expect(await screen.findByRole("link", { name: "Lihat atau batalkan" })).toHaveAttribute("href", "/settings/privacy");
  unmount();
  const { queryClient } = renderPage(<DeletionNote pathname="/settings/privacy" />);
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  expect(screen.queryByRole("link")).toBeNull();
});

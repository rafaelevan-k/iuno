import "fake-indexeddb/auto";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { beforeEach, expect, it, vi } from "vitest";
import { leaveFor } from "@/lib/auth/leave";
import { useSignOut } from "@/lib/auth/use-sign-out";
import { reportAnswer, reportNoAnswer } from "@/lib/offline/connection";
import { countUnsent } from "@/lib/offline/queue";
import { expectNoAxeViolations } from "@/test/axe";
import { deposit } from "@/test/fixtures";
import { scenarios } from "@/test/handlers";
import { depositOf, leaveChange, prepareDevice } from "@/test/queue";
import { renderPage } from "@/test/render";
import { dialog } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import { refuseBatch } from "@/test/sync-server";
import { UnsentDialog } from "./unsent-dialog";

vi.mock("@/lib/auth/leave");
const requests = recordRequests();
const paths = () => requests.sent.map(({ path }) => path.split("/").at(-1));
beforeEach(async () => {
  vi.mocked(leaveFor).mockClear();
  await prepareDevice();
});

function Page() {
  const signingOut = useSignOut();
  return <><button type="button" onClick={() => void signingOut.leave()}>Keluar</button><UnsentDialog signingOut={signingOut} /></>;
}
async function signOut() {
  const user = userEvent.setup();
  renderPage(<Page />);
  await user.click(screen.getByRole("button", { name: "Keluar" }));
  return user;
}
const isGone = () => waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith("/login"));

it("does not ask when everything has arrived, or waits on the server", async () => {
  await leaveChange({ entity: "transaction", seen: deposit, data: depositOf("1") }, "conflict");
  await signOut();
  await isGone();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("asks first, and can be called off", async () => {
  await leaveChange({ entity: "transaction", data: depositOf("1000") });
  await leaveChange({ entity: "transaction", data: depositOf("2000") }, { code: "PORTFOLIO_CONFLICT" });
  const user = await signOut();
  expect(await screen.findByRole("dialog", { name: "2 perubahan belum terkirim" })).toHaveTextContent(/perubahan itu hilang/);
  await expectNoAxeViolations(screen.getByRole("dialog"));
  await user.click(dialog().getByRole("button", { name: "Batal" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(requests.sent).toEqual([]);
  expect(await countUnsent()).toBe(2);
});

it("sends them, also what was refused before, and then signs out", async () => {
  await leaveChange({ entity: "transaction", data: depositOf("1000") });
  await leaveChange({ entity: "transaction", data: depositOf("2000") }, { code: "PORTFOLIO_CONFLICT" });
  const user = await signOut();
  await user.click(await screen.findByRole("button", { name: "Kirim lalu keluar" }));
  await isGone();
  expect(paths()).toEqual(["batch", "sign-out"]);
});

it.each([
  ["the server cannot be reached", () => [refuseBatch(() => HttpResponse.error())]],
  ["the server refuses one", () => scenarios.conflict()],
])("stays signed in when %s", async (_case, handlers) => {
  await leaveChange({ entity: "transaction", data: depositOf("1000") });
  server.use(...handlers());
  const user = await signOut();
  await user.click(await screen.findByRole("button", { name: "Kirim lalu keluar" }));
  expect(await screen.findByText(/^Belum semuanya bisa dikirim/)).toBeVisible();
  expect(paths()).toEqual(["batch"]);
  expect(await countUnsent()).toBe(1);

  await user.click(dialog().getByRole("button", { name: "Keluar dan hapus" }));
  await isGone();
  expect(await countUnsent()).toBe(0);
});

it("does not try to send without a connection", async () => {
  await leaveChange({ entity: "transaction", data: depositOf("1000") });
  const user = await signOut();
  await screen.findByRole("dialog");
  act(reportNoAnswer);
  await user.click(dialog().getByRole("button", { name: "Kirim lalu keluar" }));
  expect(requests.sent).toEqual([]);
  act(reportAnswer);
});

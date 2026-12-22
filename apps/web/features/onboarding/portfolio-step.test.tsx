import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, expect, it } from "vitest";
import { readLegalDocuments } from "@/lib/legal-documents";
import { expectNoAxeViolations } from "@/test/axe";
import { summary } from "@/test/fixtures";
import { scenarios } from "@/test/handlers";
import { importHandlers } from "@/test/import-handlers";
import { COMPLETE_PROFILE, onboardingHandlers } from "@/test/onboarding-handlers";
import { renderPage } from "@/test/render";
import { choose } from "@/test/render-portfolio";
import { server } from "@/test/server";
import { Onboarding } from "./onboarding";

const documents = await readLegalDocuments();

beforeEach(() => window.history.replaceState(null, "", "/onboarding"));

function open() {
  const api = onboardingHandlers({ consents: ["privacy_notice", "disclaimer"], profile: COMPLETE_PROFILE, step: "portfolio" });
  server.use(...api.handlers);
  return { user: userEvent.setup(), state: api.state, ...renderPage(<Onboarding documents={documents} />, { landmark: false }) };
}

const isOnStep = (number: number) => waitFor(() => expect(screen.getByText(`Langkah ${number} dari 6`)).toBeInTheDocument());

it("can be skipped, and offers an import from a file", async () => {
  server.use(...scenarios.empty());
  const { user, state, container } = open();
  expect(await screen.findByText("Belum ada transaksi yang tercatat.")).toBeInTheDocument();
  const importing = within(screen.getByRole("region", { name: "Impor dari CSV" }));
  expect(importing.getByLabelText("Pilih file CSV")).toBeEnabled();
  expect(importing.getByRole("link", { name: "Unduh template" })).toBeInTheDocument();
  await expectNoAxeViolations(container);

  await user.click(screen.getByRole("button", { name: "Lewati langkah ini" }));
  await isOnStep(6);
  expect(state.step).toBe("confirmation");
});

it("imports a file without leaving the onboarding", async () => {
  const { user } = open();
  server.use(...importHandlers().handlers);
  const importing = within(await screen.findByRole("region", { name: "Impor dari CSV" }));
  await user.upload(importing.getByLabelText("Pilih file CSV"), new File(["Tanggal;Jenis;Nominal\n2026-08-01;Setoran;750000"], "awal.csv"));
  await choose(user, "Format tanggal", /^Tahun-bulan-hari/);
  await user.click(importing.getByRole("button", { name: "Periksa file" }));
  await user.click(await importing.findByRole("button", { name: "Simpan ke ledger" }));
  expect(await importing.findByText("1 transaksi disimpan")).toBeInTheDocument();
  expect(importing.queryByRole("link", { name: "Lihat transaksi" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Lanjutkan" }));
  await isOnStep(6);
});

it("records a transaction with the dialog from the portfolio", async () => {
  const { user } = open();
  await user.click(await screen.findByRole("button", { name: "Catat transaksi" }));
  const dialog = within(screen.getByRole("dialog"));
  await user.type(dialog.getByLabelText("Nominal setoran"), "750000");
  await user.click(dialog.getByRole("button", { name: "Simpan transaksi" }));

  await waitFor(() => expect(screen.getByText("Transaksi ditambahkan ke ledger.")).toHaveAttribute("role", "status"));
  expect(screen.queryByRole("dialog")).toBeNull();
  const list = within(screen.getByRole("list", { name: "Transaksi terbaru" }));
  expect(await list.findByText("Rp 750.000")).toBeInTheDocument();
  expect(list.getByText(/Subscription reksa dana · Test Money Market Fund/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Lanjutkan" }));
  await isOnStep(6);
});

it("keeps the dialog open with the reason when a transaction is refused", async () => {
  const { user } = open();
  await user.click(await screen.findByRole("button", { name: "Catat transaksi" }));
  server.use(...scenarios.conflict());
  const dialog = within(screen.getByRole("dialog"));
  await user.type(dialog.getByLabelText("Nominal setoran"), "750000");
  await user.click(dialog.getByRole("button", { name: "Simpan transaksi" }));
  expect(await dialog.findByRole("alert")).toHaveTextContent("melebihi unit yang tercatat");

  await user.click(dialog.getByRole("button", { name: "Batal" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("button", { name: "Catat transaksi" })).toHaveFocus();
});

it("asks for the deposit that is missing", async () => {
  server.use(http.get("*/v1/portfolio/summary", () => HttpResponse.json({ ...summary, cashBalance: "-200000", cashIncomplete: { missingAmount: "200000", since: "2026-12-20" } })));
  open();
  expect(await screen.findByRole("note")).toHaveTextContent(/Mulai 20 Des 2026.*minimal Rp\s200\.000 dengan tanggal itu atau sebelumnya/);
});

it("does not need the ledger to continue", async () => {
  server.use(http.get("*/v1/portfolio/*", () => HttpResponse.error()));
  const { user } = open();
  expect(await screen.findByRole("alert")).toHaveTextContent("Catatan transaksimu belum dapat dimuat");
  expect(screen.queryByText("Belum ada transaksi yang tercatat.")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Lanjutkan" }));
  await isOnStep(6);
});

import type { DataSourceOverview } from "@iuno/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { todayInJakarta } from "@/lib/format";
import { expectNoAxeViolations } from "@/test/axe";
import { moneyMarketFund } from "@/test/fixtures";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { refuse, settingsHandlers } from "@/test/settings-handlers";
import { DataSourcesPage } from "./data-sources-page";

const at = "2026-12-26T03:00:00.000Z";
const provider = (overrides: Partial<DataSourceOverview["providers"][number]>): DataSourceOverview["providers"][number] => ({ name: "EODHD", status: "working", lastSuccessAt: at, lastFailureAt: null, lastFailure: null, pausedUntil: null, ...overrides });

function start(options: Parameters<typeof settingsHandlers>[0] = {}) {
  const { state, handlers } = settingsHandlers(options);
  server.use(...handlers);
  return { state, user: userEvent.setup(), ...renderPage(<DataSourcesPage />) };
}
const region = async (name: string) => within(await screen.findByRole("region", { name }));

it("says that prices are only typed in as long as no source is set up", async () => {
  const { container } = start();
  expect((await region("Harga otomatis")).getByText(/^Belum ada sumber yang aktif/)).toHaveTextContent("isi EODHD_API_KEY di berkas .env server");
  expect((await region("Harga yang perlu dilihat")).getByText("Belum ada instrumen di katalog.")).toBeVisible();
  expect((await region("Indikator ekonomi")).getAllByText("Belum ada nilainya.")).toHaveLength(4);
  await expectNoAxeViolations(container);
});

it("shows how each source does, and which prices need a look", async () => {
  start({ sources: {
    providers: [provider({}), provider({ name: "Sumber kedua", status: "paused", lastSuccessAt: null, lastFailureAt: at, lastFailure: "RATE_LIMITED", pausedUntil: "2026-12-26T09:00:00.000Z" })],
    prices: {
      trackedCount: 3,
      outdated: [{ instrumentId: moneyMarketFund.id, name: moneyMarketFund.name, status: "stale", latestDate: "2026-11-01" }],
      held: [{ instrumentId: "00000000-0000-4000-8000-000000000002", name: "PT Contoh Tbk", provider: "EODHD", reason: "UNUSUAL_CHANGE", receivedAt: at }],
    },
  } });
  const sources = await region("Harga otomatis");
  expect(sources.getByText("Berjalan")).toBeVisible();
  expect(sources.getByText(/^Belum pernah berhasil\./)).toHaveTextContent(/Terakhir gagal .*: kuotanya habis\. Ditanya lagi setelah/);
  const prices = await region("Harga yang perlu dilihat");
  expect(prices.getByText("Harga dari EODHD ditahan karena perubahannya tidak wajar.")).toBeVisible();
  expect(prices.getByText("Harga terakhir 1 Nov 2026.")).toBeVisible();
  expect(prices.getByRole("link", { name: moneyMarketFund.name })).toHaveAttribute("href", `/explore/${moneyMarketFund.id}`);
});

it("records what an indicator is now", async () => {
  const { state, user } = start({ indicators: [{ indicator: "bi_rate", date: "2026-08-20", value: "5", source: "Bank Indonesia", version: 1, receivedAt: at }] });
  const indicators = await region("Indikator ekonomi");
  expect(indicators.getByText("Perlu diperbarui")).toBeVisible();
  await user.click(indicators.getByRole("button", { name: "Catat nilai BI-Rate" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Catat BI-Rate" }));
  expect(dialog.getByLabelText("Sumber")).toHaveValue("Bank Indonesia");
  await user.type(dialog.getByLabelText("Nilai (persen per tahun)"), "lima{Enter}");
  expect(dialog.getByLabelText("Nilai (persen per tahun)")).toHaveAccessibleDescription("Isi persennya, misalnya 4,75.");
  expect(dialog.getByLabelText("Nilai (persen per tahun)")).toHaveFocus();
  await expectNoAxeViolations(document.body);

  await user.clear(dialog.getByLabelText("Nilai (persen per tahun)"));
  await user.type(dialog.getByLabelText("Nilai (persen per tahun)"), "4,75{Enter}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(state.recordedIndicators).toEqual([{ indicator: "bi_rate", date: todayInJakarta(), value: "4.75", source: "Bank Indonesia" }]);
  expect(indicators.getByText(/dari Bank Indonesia$/)).toHaveTextContent(/^4,75%/);
});

it("offers to try again when it cannot be loaded", async () => {
  const { handlers } = settingsHandlers();
  server.use(refuse("*/v1/data-sources"), ...handlers);
  const user = userEvent.setup();
  renderPage(<DataSourcesPage />);
  expect(await screen.findByText("Sumber data belum dapat dimuat")).toBeVisible();
  server.use(...handlers);
  await user.click(screen.getByRole("button", { name: "Coba lagi" }));
  expect(await screen.findByRole("region", { name: "Harga otomatis" })).toBeVisible();
});

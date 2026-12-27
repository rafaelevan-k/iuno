import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { baseline, emptySummary, moneyMarketFund, summary } from "@/test/fixtures";
import { ledgerHandlers, scenarios } from "@/test/handlers";
import { COMPLETE_PROFILE, onboardingHandlers } from "@/test/onboarding-handlers";
import { makeSettings } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { settingsHandlers } from "@/test/settings-handlers";
import { LimitsPage } from "./limits-page";

function start(settings = makeSettings(), { portfolio = summary } = {}) {
  const { state, handlers } = settingsHandlers({ settings });
  server.use(...onboardingHandlers({ profile: COMPLETE_PROFILE, baseline }).handlers, ...ledgerHandlers({ summary: portfolio, transactions: [], instruments: [moneyMarketFund] }), ...handlers);
  return { state, user: userEvent.setup(), ...renderPage(<LimitsPage />) };
}
const part = async (name: string) => within(await screen.findByRole("region", { name }));
async function retype(user: ReturnType<typeof userEvent.setup>, field: HTMLElement, value: string) {
  await user.clear(field);
  if (value !== "") await user.type(field, value);
}

it("saves the shares by themselves and says what they mean for the portfolio", async () => {
  const { state, user, container } = start();
  const shares = await part("Batas porsi");
  const fund = shares.getByLabelText("Reksa dana pasar uang");
  await waitFor(() => expect(fund).toHaveAccessibleDescription(/Porsimu sekarang 41,46%\.$/));
  await retype(user, fund, "30,5");
  expect(fund).toHaveAccessibleDescription(/sudah di atas batas ini\. Iuno berhenti menyarankan pembelian di sini, dan yang sudah kamu punya tidak perlu dijual/);
  await retype(user, shares.getByLabelText("Saham"), "0");
  expect(shares.getByLabelText("Saham")).toHaveAccessibleDescription("Tidak akan pernah disarankan.");
  expect(shares.getByRole("status")).toHaveTextContent("Belum disimpan");
  await expectNoAxeViolations(container);

  await user.click(shares.getByRole("button", { name: "Simpan batas porsi" }));
  await waitFor(() => expect(state.settings).toMatchObject({ version: 1, maxAssetClassExposure: { money_market_fund: "30.5", equity: "0", bond_fund: "80" }, maxIssuerExposure: "10" }));
  await waitFor(() => expect(shares.getByRole("status")).toBeEmptyDOMElement());
});

it("does not send what is out of range, and leads to it", async () => {
  const { state, user } = start();
  const shares = await part("Batas porsi");
  await retype(user, shares.getByLabelText("Saham"), "101");
  await retype(user, shares.getByLabelText("Per perusahaan"), "");
  await user.click(shares.getByRole("button", { name: "Simpan batas porsi" }));
  expect(shares.getByLabelText("Saham")).toHaveFocus();
  expect(shares.getByLabelText("Saham")).toHaveAccessibleDescription(/^Isi persentase dari 0 sampai 100\./);
  expect(shares.getByLabelText("Per perusahaan")).toHaveAccessibleDescription(/^Isi persentasenya, atau 0/);
  expect(state.settings.version).toBe(0);
});

it("keeps what was typed when the same part was changed from elsewhere", async () => {
  const { state, user } = start();
  const reserve = await part("Cadangan kas");
  await retype(user, reserve.getByLabelText("Yang selalu disisihkan"), "50000");
  state.settings = makeSettings({ version: 3, cashBuffer: "75000", monthlyAiBudget: "20000" });
  await user.click(reserve.getByRole("button", { name: "Simpan cadangan" }));
  expect(await reserve.findByRole("alert")).toHaveTextContent("Bagian ini sudah diubah dari tempat lain, jadi isianmu belum disimpan.");
  expect(reserve.getByLabelText("Yang selalu disisihkan")).toHaveValue("50.000");
  expect(state.settings).toMatchObject({ version: 3, cashBuffer: "75000" });

  // Only this part is replaced, and only now that the user knows.
  await user.click(reserve.getByRole("button", { name: "Simpan cadangan" }));
  await waitFor(() => expect(state.settings).toMatchObject({ version: 4, cashBuffer: "50000", monthlyAiBudget: "20000" }));
});

it("shows what is saved now when the user gives up on a conflict", async () => {
  const { state, user } = start();
  const reserve = await part("Cadangan kas");
  await retype(user, reserve.getByLabelText("Yang selalu disisihkan"), "50000");
  state.settings = makeSettings({ version: 3, cashBuffer: "75000" });
  await user.click(reserve.getByRole("button", { name: "Simpan cadangan" }));
  await reserve.findByRole("alert");
  await user.click(reserve.getByRole("button", { name: "Batalkan perubahan" }));
  expect(reserve.getByLabelText("Yang selalu disisihkan")).toHaveValue("75.000");
  expect(reserve.queryByRole("alert")).toBeNull();
});

it("warns when the reserve leaves nothing to invest", async () => {
  const { user } = start();
  const reserve = await part("Cadangan kas");
  const field = reserve.getByLabelText("Yang selalu disisihkan");
  await retype(user, field, "50000");
  await waitFor(() => expect(field).toHaveAccessibleDescription(/paling banyak Rp\s150\.000(,00)? yang bisa disarankan/));
  await retype(user, field, "200000");
  expect(field).toHaveAccessibleDescription(/Iuno tidak akan menyarankan pembelian apa pun/);
});

it("fills in the limits that Iuno starts with, without saving them yet", async () => {
  const { state, user } = start(makeSettings({ version: 2, maxIssuerExposure: "35" }));
  const shares = await part("Batas porsi");
  await user.click(shares.getByRole("button", { name: "Isi dengan batas bawaan Iuno" }));
  expect(shares.getByLabelText("Per perusahaan")).toHaveValue("10");
  expect(state.settings.maxIssuerExposure).toBe("35");
  await user.click(shares.getByRole("button", { name: "Simpan batas porsi" }));
  await waitFor(() => expect(state.settings.maxIssuerExposure).toBe("10"));
});

it("keeps an instrument and an issuer off every recommendation", async () => {
  const { state, user, container } = start();
  const list = await part("Daftar larangan");
  await user.click(list.getByRole("button", { name: "Tambah instrumen: Instrumen" }));
  await user.click(await list.findByRole("option", { name: /Test Money Market Fund/ }));
  await waitFor(() => expect(state.settings.excludedInstrumentIds).toEqual([moneyMarketFund.id]));

  await user.type(list.getByLabelText("Nama yang dilarang"), " test  manager {Enter}");
  await waitFor(() => expect(state.settings.excludedIssuers).toEqual(["test manager"]));
  expect(await list.findByText("1 produk di katalog")).toBeVisible();
  await user.type(list.getByLabelText("Nama yang dilarang"), "Test Manager{Enter}");
  expect(list.getByLabelText("Nama yang dilarang")).toHaveAccessibleDescription("Nama ini sudah ada di daftar.");
  await expectNoAxeViolations(container);

  await user.click(list.getByRole("button", { name: "Lepas Test Money Market Fund" }));
  await waitFor(() => expect(state.settings).toMatchObject({ excludedInstrumentIds: [], excludedIssuers: ["test manager"] }));
});

it("says nothing about shares without a portfolio", async () => {
  start(makeSettings(), { portfolio: emptySummary });
  const shares = await part("Batas porsi");
  expect(shares.getByLabelText("Saham")).not.toHaveAccessibleDescription();
});

it("offers to try again when it cannot be loaded", async () => {
  server.use(...scenarios.broken());
  const user = userEvent.setup();
  renderPage(<LimitsPage />);
  expect(await screen.findByText("Batas investasi belum dapat dimuat")).toBeVisible();
  server.use(...settingsHandlers().handlers, ...scenarios.success());
  await user.click(screen.getByRole("button", { name: "Coba lagi" }));
  expect(await screen.findByRole("region", { name: "Batas porsi" })).toBeVisible();
});

import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readLegalDocuments } from "@/lib/legal-documents";
import { expectNoAxeViolations } from "@/test/axe";
import { baseline } from "@/test/fixtures";
import { onboardingHandlers } from "@/test/onboarding-handlers";
import { invalid } from "@/test/problems";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { Onboarding } from "./onboarding";

const documents = await readLegalDocuments();
const BASELINES = "*/v1/profile/financial-baselines";

beforeEach(() => window.history.replaceState(null, "", "/onboarding"));
afterEach(() => vi.useRealTimers());

function open(initial: Parameters<typeof onboardingHandlers>[0] = {}) {
  const api = onboardingHandlers({ consents: ["privacy_notice", "disclaimer"], step: "baseline", ...initial });
  server.use(...api.handlers);
  return { user: userEvent.setup(), state: api.state, ...renderPage(<Onboarding documents={documents} />, { landmark: false }) };
}

const field = (name: string | RegExp) => screen.findByRole<HTMLInputElement>("textbox", { name });
const date = () => screen.findByLabelText<HTMLInputElement>(/^Berlaku sejak/);
const save = () => screen.getByRole("button", { name: "Simpan dan lanjutkan" });
const isOnStep = (number: number) => waitFor(() => expect(screen.getByText(`Langkah ${number} dari 6`)).toBeInTheDocument());
const figure = (term: string) => within(screen.getByRole("region", { name: "Ringkasan" })).getByText(term).parentElement;

const AMOUNTS = { "Pemasukan per bulan": "2200000", "Pengeluaran per bulan": "1500000", "Total utang": "0", "Dana darurat saat ini": "1000000", "Budget investasi per bulan": "200000" };
const SENT = { currency: "IDR", monthlyIncome: "2200000", monthlyExpenses: "1500000", totalDebt: "0", emergencyFundCurrent: "1000000", investableBudget: "200000", liquidityNeed: "0" };

async function fill(user: ReturnType<typeof userEvent.setup>, amounts: Record<string, string> = AMOUNTS) {
  for (const [name, amount] of Object.entries(amounts)) {
    const input = await field(name);
    await user.clear(input);
    await user.type(input, amount);
  }
}

describe("filling in the baseline", () => {
  it("starts empty and explains every field", async () => {
    const { container } = open();
    await field("Pemasukan per bulan");
    const inputs = [...container.querySelectorAll("input")];
    expect(inputs).toHaveLength(8);
    for (const input of inputs) {
      expect(input).toHaveValue("");
      expect(input).toHaveAccessibleDescription(/\S/);
    }
    expect(figure("Sisa kas per bulan")).toHaveTextContent("Tidak tersedia");
    await expectNoAxeViolations(container);
  });

  it("does not take an empty field for zero", async () => {
    const { user, state } = open();
    await fill(user, { "Pemasukan per bulan": "2200000", "Total utang": "0" });
    await user.click(save());
    const expenses = await field("Pengeluaran per bulan");
    await waitFor(() => expect(expenses).toHaveFocus());
    expect(expenses).toBeInvalid();
    expect(expenses).toHaveAccessibleDescription(/^Isi nominalnya, atau 0 kalau tidak ada\./);
    expect(await field("Total utang")).toBeValid();
    expect(await field(/^Target dana darurat/)).toBeValid();
    expect(state.baselines).toEqual([]);
  });

  it("saves the amounts and continues with the next step", async () => {
    const { user, state } = open();
    await fill(user);
    await user.click(save());
    await isOnStep(3);
    // No date and no target: the API decides both.
    expect(state.baselines).toEqual([SENT]);
    expect(state.step).toBe("risk_profile");
  });

  it("sends the optional fields, with the day as it starts in Jakarta", async () => {
    const { user, state } = open();
    await fill(user, { ...AMOUNTS, "Pemasukan per bulan": "2200000,50" });
    await user.type(await field(/^Target dana darurat/), "9000000");
    await user.type(await field(/^Kebutuhan likuiditas/), "750000");
    await user.type(await date(), "2026-08-01");
    await user.click(save());
    await isOnStep(3);
    expect(state.baselines).toEqual([{ ...SENT, monthlyIncome: "2200000.5", emergencyFundTarget: "9000000", liquidityNeed: "750000", effectiveFrom: "2026-07-31T17:00:00.000Z" }]);
  });

  it("lets the API pick the time when the day is today in Jakarta", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-21T20:00:00.000Z") });
    const { user, state } = open();
    await fill(user);
    expect(await date()).toHaveAttribute("max", "2026-12-22");
    await user.type(await date(), "2026-12-22");
    await user.click(save());
    await isOnStep(3);
    expect(state.baselines).toEqual([SENT]);
  });

  it("does not take a half-typed date for today", async () => {
    const { user, state } = open();
    await fill(user);
    Object.defineProperty(await date(), "validity", { value: { badInput: true } });
    await user.click(save());
    await waitFor(async () => expect(await date()).toBeInvalid());
    expect(await date()).toHaveAccessibleDescription(/^Lengkapi tanggalnya, atau kosongkan\./);
    expect(state.baselines).toEqual([]);
  });
});

describe("the summary", () => {
  it("follows what is typed", async () => {
    const { user } = open();
    await fill(user);
    expect(figure("Sisa kas per bulan")).toHaveTextContent(/Rp\s700\.000/);
    expect(figure("Dana darurat cukup untuk")).toHaveTextContent("0,6 bulan");
    expect(figure("Target dana darurat")).toHaveTextContent(/Rp\s4\.500\.000.*3 kali pengeluaran/);
    await user.type(await field(/^Target dana darurat/), "9000000");
    expect(figure("Target dana darurat")).toHaveTextContent(/Rp\s9\.000\.000.*Target yang kamu isi/);
  });

  it("warns about a budget above what is left, without stopping anyone", async () => {
    const { user, state } = open();
    await fill(user, { ...AMOUNTS, "Budget investasi per bulan": "700000" });
    expect(screen.queryByText(/melebihi sisa kas/)).toBeNull();
    await user.type(await field("Budget investasi per bulan"), ",01");
    expect(screen.getByText(/melebihi sisa kas/).closest("[role=status]")).not.toBeNull();
    await user.click(save());
    await isOnStep(3);
    expect(state.baselines[0]?.investableBudget).toBe("700000.01");
  });

  it("handles a shortfall and a month without expenses", async () => {
    const { user } = open();
    await fill(user, { "Pemasukan per bulan": "1000000", "Pengeluaran per bulan": "1500000", "Dana darurat saat ini": "500000" });
    expect(figure("Sisa kas per bulan")).toHaveTextContent(/-Rp\s500\.000/);
    await fill(user, { "Pengeluaran per bulan": "0" });
    expect(figure("Dana darurat cukup untuk")).toHaveTextContent("Tidak bisa dihitung tanpa pengeluaran");
  });
});

describe("when saving fails", () => {
  it.each([
    ["monthlyExpenses", () => field("Pengeluaran per bulan"), "Pengeluaran bulanan terlalu besar."],
    ["effectiveFrom", date, "Tanggal berlaku tidak boleh di masa depan."],
  ])("shows the API's error at %s", async (name, input, message) => {
    const { user } = open();
    await fill(user);
    server.use(http.post(BASELINES, ({ request }) => invalid(request, [{ path: ["body", name], code: "custom", message }]), { once: true }));
    await user.click(save());
    await waitFor(async () => expect(await input()).toBeInvalid());
    expect((await input()).getAttribute("aria-describedby")?.split(" ").map((id) => document.getElementById(id)?.textContent)[0]).toBe(message);
    expect(await input()).toHaveFocus();
    expect(document.querySelectorAll("[aria-invalid=true]")).toHaveLength(1);
    expect(await field("Pemasukan per bulan")).toHaveValue("2.200.000");

    await user.click(save());
    await isOnStep(3);
  });

  it("keeps the key when the same amounts are sent again, and only then", async () => {
    const { user } = open();
    await fill(user);
    const keys: (string | null)[] = [];
    server.use(http.post(BASELINES, ({ request }) => { keys.push(request.headers.get("Idempotency-Key")); return HttpResponse.error(); }));
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      await user.click(save());
      await waitFor(() => expect(keys).toHaveLength(attempt));
      expect(await screen.findByRole("alert")).toHaveTextContent("belum dapat dijangkau");
    }
    await user.type(await field("Total utang"), "5");
    await user.click(save());
    await waitFor(() => expect(keys).toHaveLength(3));
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it("does not save twice when only the next step could not be opened", async () => {
    const { user, state } = open();
    await fill(user);
    server.use(http.patch("*/v1/onboarding", () => HttpResponse.error(), { once: true }));
    await user.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("belum dapat dijangkau");
    await user.click(save());
    await isOnStep(3);
    expect(state.baselines).toHaveLength(1);
  });

  it.each([
    ["the page has not noticed", false],
    ["the page refreshed behind the form", true],
  ])("does not replace a newer version when %s", async (_name, refreshed) => {
    const { user, state, queryClient } = open({ baseline });
    await fill(user, { "Total utang": "50000" });
    state.baseline = { ...baseline, version: 3, monthlyIncome: "9000000" };
    if (refreshed) await queryClient.refetchQueries();
    await user.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("sudah diubah dari tempat lain");
    expect(state.baselines).toEqual([]);
    expect(await field("Total utang")).toHaveValue("50.000");

    await user.click(save());
    await isOnStep(3);
    expect(state.baselines).toHaveLength(1);
  });

  it("recovers when the saved baseline could not be loaded", async () => {
    const { user } = open();
    server.use(http.get(`${BASELINES}/current`, () => HttpResponse.error()));
    // The page asks again by itself first.
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Kondisi keuangan belum dapat dimuat");
    expect(screen.queryByRole("textbox")).toBeNull();
    server.use(...onboardingHandlers({ consents: ["privacy_notice", "disclaimer"], step: "baseline" }).handlers);
    await user.click(within(alert).getByRole("button", { name: "Coba lagi" }));
    expect(await field("Pemasukan per bulan")).toHaveValue("");
  });
});

describe("returning to the step", () => {
  it("shows what is on record and adds no version without a change", async () => {
    const { user, state } = open({ baseline });
    expect(await field("Dana darurat saat ini")).toHaveValue("1.000.000,5");
    expect(await field(/^Target dana darurat/)).toHaveValue(""); // It was calculated, not chosen.
    expect(await date()).toHaveAccessibleDescription(/berlaku sejak 20 Des 2026/);
    await user.type(await field("Dana darurat saat ini"), "0"); // ",50" is the same amount.
    await user.click(save());
    await isOnStep(3);
    expect(state.baselines).toEqual([]);
  });

  it("adds a version when the default target becomes a chosen one", async () => {
    const { user, state } = open({ baseline });
    await user.type(await field(/^Target dana darurat/), "4500000");
    await user.click(save());
    await isOnStep(3);
    expect(state.baselines).toHaveLength(1);
  });

  it("keeps what was typed while looking at another step", async () => {
    const { user, state } = open();
    await fill(user, { "Pemasukan per bulan": "2200000" });
    await user.click(screen.getByRole("button", { name: "Kembali" }));
    await isOnStep(1);
    await user.click(await screen.findByRole("button", { name: /Keuangan$/ }));
    expect(await field("Pemasukan per bulan")).toHaveValue("2.200.000");
    expect(state.baselines).toEqual([]);
  });
});

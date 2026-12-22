import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { readLegalDocuments, type LegalDocuments } from "@/lib/legal-documents";
import { expectNoAxeViolations } from "@/test/axe";
import { inMonths, makeGoal } from "@/test/goal-handlers";
import { onboardingHandlers } from "@/test/onboarding-handlers";
import { invalid } from "@/test/problems";
import { renderPage } from "@/test/render";
import { answerAll, assess } from "@/test/risk-profile-handlers";
import { server } from "@/test/server";
import { Onboarding } from "./onboarding";

const documents: LegalDocuments = await readLegalDocuments();
const SECOND_ID = "00000000-0000-4000-8000-000000000199";

beforeEach(() => window.history.replaceState(null, "", "/onboarding"));

type Sent = { method: string; key: string | null; ifMatch: string | null };

async function open({ level = 7, goals = [] }: { level?: number; goals?: ReturnType<typeof makeGoal>[] } = {}) {
  const api = onboardingHandlers({
    consents: ["privacy_notice", "disclaimer"],
    profile: { financial_baseline: true },
    assessment: assess(answerAll(1), { maxInstrumentRiskLevel: level }),
    goals,
    step: "goals",
  });
  server.use(...api.handlers);
  const sent: Sent[] = [];
  server.events.removeAllListeners();
  server.events.on("request:start", ({ request }) => {
    if (request.method !== "GET" && request.url.includes("/v1/goals")) sent.push({ method: request.method, key: request.headers.get("Idempotency-Key"), ifMatch: request.headers.get("If-Match") });
  });
  const view = renderPage(<Onboarding documents={documents} />, { landmark: false });
  await screen.findByRole("heading", { level: 2, name: goals.length === 0 ? "Tujuan baru" : "Tujuanmu" });
  return { user: userEvent.setup(), api, state: api.state, sent, ...view };
}

const field = (name: string | RegExp) => screen.getByRole("textbox", { name });
const dateField = () => screen.getByLabelText<HTMLInputElement>("Tanggal target");
const save = () => screen.getByRole("button", { name: "Simpan tujuan" });
const card = (name: string) => within(screen.getByRole("article", { name }));

const SHARES = ["Kas", "Reksa dana pasar uang", "Reksa dana obligasi", "Reksa dana saham", "Obligasi negara", "Obligasi korporasi", "Saham"];
/** The shares that are filled in, by name. */
const shares = () => Object.fromEntries(SHARES.map((name) => [name, (field(name) as HTMLInputElement).value] as const).filter(([, value]) => value !== ""));

async function retype(user: ReturnType<typeof userEvent.setup>, input: HTMLElement, text: string) {
  await user.clear(input);
  if (text) await user.type(input, text);
}

describe("the first goal", () => {
  it("is saved with the suggested allocation, then opens the portfolio", async () => {
    const { user, state, container } = await open({ level: 5 });
    expect(document.body).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Batal" })).toBeNull();
    await user.type(field("Nama tujuan"), "Biaya wisuda");
    await user.type(field("Target"), "12000000");
    await user.type(dateField(), inMonths(12));
    await waitFor(() => expect(shares()).toEqual({ "Reksa dana pasar uang": "70", "Reksa dana obligasi": "30" }));
    expect(screen.getByRole("group", { name: "Target alokasi" })).toHaveAccessibleDescription(/adalah saran untuk sisa waktu 12 bulan dan tingkat risiko paling tinggi 5 dari 7\..*bukan rekomendasi untuk membeli/);
    await expectNoAxeViolations(container);

    await user.click(save());
    expect(await screen.findByRole("heading", { level: 2, name: "Tujuanmu" })).toHaveFocus();
    expect(state.goal.saved).toEqual([{ name: "Biaya wisuda", targetAmount: "12000000", targetDate: inMonths(12), priority: 1, liquidityNeed: "0", targetAllocation: { money_market_fund: "70", bond_fund: "30" } }]);
    expect(card("Biaya wisuda").getByText("Rp 1.000.000")).toBeInTheDocument();
    expect(card("Biaya wisuda").getByText("Per bulan, dengan asumsi hasil investasi 0%")).toBeInTheDocument();
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole("button", { name: "Lanjutkan" }));
    await waitFor(() => expect(screen.getByText("Langkah 5 dari 6")).toBeInTheDocument());
    expect(state.step).toBe("portfolio");
  });

  it("says what is missing and starts at the first field", async () => {
    const { user, sent } = await open();
    await user.click(save());
    await waitFor(() => expect(field("Nama tujuan")).toHaveFocus());
    expect(field("Nama tujuan")).toHaveAccessibleDescription(/^Beri nama untuk tujuan ini\./);
    expect(field("Target")).toHaveAccessibleDescription(/^Isi nominal targetnya\./);
    expect(dateField()).toHaveAccessibleDescription(/^Isi tanggal targetnya\./);
    expect(screen.getByText("Jumlah target alokasi harus 100%, sekarang 0%.")).toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it.each([
    ["targetDate", "Tanggal target paling lama 100 tahun dari sekarang.", dateField],
    ["liquidityNeed", "Kebutuhan likuiditas tidak boleh melebihi target.", () => field(/^Kebutuhan likuiditas/)],
    ["targetAllocation", "Alokasi ini tidak diterima.", () => field("Kas")],
  ])("shows next to %s why the API refused it", async (name, message, control) => {
    const { user } = await open();
    server.use(http.post("*/v1/goals", ({ request }) => invalid(request, [{ path: ["body", name], code: "custom", message }])));
    await user.type(field("Nama tujuan"), "Rumah");
    await user.type(field("Target"), "500000000");
    await user.type(dateField(), inMonths(60));
    await user.click(save());
    await waitFor(() => expect(control()).toHaveFocus());
    expect(control()).toBeInvalid();
    expect(control()).toHaveAccessibleDescription(new RegExp(`^${message}`));
    expect(field("Nama tujuan")).toHaveValue("Rumah");
  });

  it("sends the same key when saving again after a lost answer", async () => {
    const { user, state, sent } = await open();
    server.use(http.post("*/v1/goals", () => HttpResponse.error(), { once: true }));
    await user.type(field("Nama tujuan"), "Rumah");
    await user.type(field("Target"), "500000000");
    await user.type(dateField(), inMonths(60));
    await user.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("belum dapat dijangkau");
    await user.click(save());
    await screen.findByRole("heading", { name: "Tujuanmu" });
    expect(sent).toHaveLength(2);
    expect(sent[0]?.key).toBe(sent[1]?.key);
    expect(state.goal.saved).toHaveLength(1);
  });

  it("stays as it was typed while looking at another step", async () => {
    const { user } = await open();
    await user.type(field("Nama tujuan"), "Rumah");
    await user.type(dateField(), inMonths(12));
    await waitFor(() => expect(shares()).toEqual({ "Reksa dana pasar uang": "70", "Reksa dana obligasi": "30" }));
    await retype(user, field("Reksa dana obligasi"), "20");
    await user.click(screen.getByRole("button", { name: "Kembali" }));
    await waitFor(() => expect(screen.getByText("Langkah 3 dari 6")).toBeInTheDocument());
    await user.click(await screen.findByRole("button", { name: "Lanjutkan" }));

    await waitFor(() => expect(field("Nama tujuan")).toHaveValue("Rumah"));
    expect(dateField()).toHaveValue(inMonths(12));
    expect(shares()).toEqual({ "Reksa dana pasar uang": "70", "Reksa dana obligasi": "20" });
  });
});

describe("the suggested allocation", () => {
  it("follows the date, the target, and what must stay liquid", async () => {
    const { user } = await open();
    expect(shares()).toEqual({});
    expect(screen.getByText(/Isi tanggal target untuk mendapat saran\./)).toBeInTheDocument();
    await user.type(dateField(), inMonths(120));
    await waitFor(() => expect(shares()).toEqual({ "Reksa dana pasar uang": "20", "Reksa dana obligasi": "20", "Reksa dana saham": "60" }));

    await user.type(field("Target"), "10000000");
    await user.type(field(/^Kebutuhan likuiditas/), "5000000");
    await waitFor(() => expect(shares()).toEqual({ "Reksa dana pasar uang": "50", "Reksa dana obligasi": "20", "Reksa dana saham": "30" }));
  });

  it("stays within the risk limit", async () => {
    const { user } = await open({ level: 2 });
    await user.type(dateField(), inMonths(120));
    await waitFor(() => expect(shares()).toEqual({ "Reksa dana pasar uang": "20", "Obligasi negara": "80" }));
  });

  it("never replaces shares that were typed, until it is asked for", async () => {
    const { user } = await open();
    await user.type(dateField(), inMonths(12));
    await waitFor(() => expect(shares()).toEqual({ "Reksa dana pasar uang": "70", "Reksa dana obligasi": "30" }));
    expect(screen.queryByRole("button", { name: "Pakai saran" })).toBeNull();

    await retype(user, field("Reksa dana obligasi"), "12,5");
    await retype(user, dateField(), inMonths(60));
    expect(shares()).toEqual({ "Reksa dana pasar uang": "70", "Reksa dana obligasi": "12,5" });
    expect(screen.getByText("Jumlah")).toHaveTextContent("82,5%");

    await user.click(screen.getByRole("button", { name: "Pakai saran" }));
    await waitFor(() => expect(shares()).toEqual({ "Reksa dana pasar uang": "20", "Reksa dana obligasi": "40", "Reksa dana saham": "40" }));
  });

  it("asks for exactly 100%, and clears the message once it is", async () => {
    const { user, sent } = await open();
    await user.type(field("Nama tujuan"), "Rumah");
    await user.type(field("Target"), "500000000");
    await user.type(dateField(), inMonths(12));
    await waitFor(() => expect(shares()).toHaveProperty("Reksa dana obligasi", "30"));
    await retype(user, field("Reksa dana obligasi"), "29,9");
    await user.click(save());
    await waitFor(() => expect(field("Kas")).toHaveFocus());
    expect(field("Kas")).toHaveAccessibleDescription("Jumlah target alokasi harus 100%, sekarang 99,9%.");
    expect(sent).toEqual([]);

    await user.type(field("Kas"), "0,1");
    await waitFor(() => expect(field("Kas")).toBeValid());
    await retype(user, field("Kas"), "5");
    await waitFor(() => expect(field("Kas")).toBeInvalid());
    await user.click(screen.getByRole("button", { name: "Pakai saran" }));
    await waitFor(() => expect(field("Kas")).toBeValid());
    await retype(user, field("Kas"), "sedikit");
    await waitFor(() => expect(field("Kas")).toHaveAccessibleDescription("Isi persentase seperti 12,5."));
    expect(screen.getByText("Jumlah")).toHaveTextContent("—");
  });

  it("suggests nothing for a date that has passed", async () => {
    const { user } = await open();
    await user.type(dateField(), "2020-01-01");
    expect(dateField()).toHaveValue("2020-01-01");
    expect(shares()).toEqual({});
  });

  it("is left out when the risk profile could not be loaded, without stopping the form", async () => {
    const { user, queryClient, state } = await open();
    server.use(http.get("*/v1/risk-assessments/current", () => HttpResponse.error()));
    await queryClient.resetQueries({ queryKey: ["risk-profile"] });
    expect(await screen.findByText(/profil risikomu belum dapat dimuat/)).toBeInTheDocument();
    await user.type(field("Nama tujuan"), "Rumah");
    await user.type(field("Target"), "500000000");
    await user.type(dateField(), inMonths(60));
    await user.type(field("Kas"), "100");
    await user.click(save());
    await screen.findByRole("article", { name: "Rumah" });
    expect(state.goal.saved).toMatchObject([{ targetAllocation: { cash: "100" } }]);
  });
});

describe("goals on record", () => {
  const education = () => makeGoal({ targetAllocation: { money_market_fund: "87.5", bond_fund: "12.5" } });

  it("adds another one, less important by default", async () => {
    const { user, state } = await open({ goals: [education()] });
    await user.click(screen.getByRole("button", { name: "Tambah tujuan" }));
    expect(screen.getByRole("heading", { name: "Tujuan baru" })).toHaveFocus();
    expect(screen.getByRole("combobox", { name: "Prioritas" })).toHaveTextContent("2 · Penting");
    await user.type(field("Nama tujuan"), "Dana darurat");
    await user.type(field("Target"), "6000000");
    await user.type(dateField(), inMonths(6));
    await user.click(screen.getByRole("combobox", { name: "Prioritas" }));
    await user.click(await screen.findByRole("option", { name: "1 · Paling penting" }));
    await user.click(save());

    await screen.findByRole("heading", { name: "Tujuanmu" });
    // The same priority, but this one is due first.
    expect(screen.getAllByRole("article").map((item) => within(item).getByRole("heading", { level: 3 }).textContent)).toEqual(["Dana darurat", "Dana pendidikan"]);
    expect(state.goal.saved).toMatchObject([{ priority: 1, targetAllocation: { money_market_fund: "100" } }]);
  });

  it("changes one without touching its allocation or its status", async () => {
    const { user, state, sent } = await open({ goals: [makeGoal({ ...pick(education()) }, { status: "active" }), makeGoal({ name: "Laptop", priority: 2 }, { id: SECOND_ID, status: "paused" })] });
    await user.click(screen.getByRole("button", { name: "Ubah Laptop" }));
    expect(screen.getByRole("heading", { name: "Ubah tujuan" })).toHaveFocus();
    expect(field(/^Kebutuhan likuiditas/)).toHaveValue("");
    await retype(user, dateField(), inMonths(60));
    await retype(user, field("Target"), "9000000");
    expect(shares()).toEqual({ "Reksa dana pasar uang": "100" });
    await user.click(save());
    await screen.findByRole("heading", { name: "Tujuanmu" });
    expect(sent).toMatchObject([{ method: "PUT", ifMatch: '"1"' }]);
    expect(state.goal.saved).toMatchObject([{ name: "Laptop", targetAmount: "9000000", status: "paused", targetAllocation: { money_market_fund: "100" } }]);
    expect(card("Laptop").getByText("Dijeda")).toBeInTheDocument();
  });

  it("sends nothing when nothing changed, or when it is cancelled", async () => {
    const { user, sent } = await open({ goals: [education()] });
    await user.click(screen.getByRole("button", { name: "Ubah Dana pendidikan" }));
    expect(shares()).toEqual({ "Reksa dana pasar uang": "87,5", "Reksa dana obligasi": "12,5" });
    await user.click(save());
    await screen.findByRole("heading", { name: "Tujuanmu" });

    await user.click(screen.getByRole("button", { name: "Ubah Dana pendidikan" }));
    await retype(user, field("Nama tujuan"), "Salah");
    await user.click(screen.getByRole("button", { name: "Batal" }));
    expect(await screen.findByRole("heading", { name: "Tujuanmu" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Ubah Dana pendidikan" }));
    expect(field("Nama tujuan")).toHaveValue("Dana pendidikan");
    expect(sent).toEqual([]);
  });

  it("does not replace a newer version unnoticed", async () => {
    const { user, state, sent } = await open({ goals: [education()] });
    await user.click(screen.getByRole("button", { name: "Ubah Dana pendidikan" }));
    await retype(user, field("Nama tujuan"), "Kuliah S2");
    state.goal.goals = [makeGoal({ name: "Dari tablet" }, { version: 4 })];
    await user.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("sudah diubah dari tempat lain, jadi isian ini belum disimpan");
    expect(field("Nama tujuan")).toHaveValue("Kuliah S2");

    await waitFor(async () => { await user.click(save()); expect(sent.at(-1)?.ifMatch).toBe('"4"'); });
    await screen.findByRole("article", { name: "Kuliah S2" });
    expect(state.goal.saved).toHaveLength(1);
  });

  it("offers to add it again when it was archived elsewhere", async () => {
    const { user, state, sent } = await open({ goals: [education()] });
    await user.click(screen.getByRole("button", { name: "Ubah Dana pendidikan" }));
    await retype(user, field("Nama tujuan"), "Kuliah S2");
    state.goal.goals = [makeGoal({}, { version: 2, status: "archived" })];
    await user.click(save());
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("sudah diarsipkan dari tempat lain"));
    expect(screen.getByRole("heading", { name: "Tujuan baru" })).toBeInTheDocument();
    await user.click(save());
    await screen.findByRole("article", { name: "Kuliah S2" });
    expect(sent.at(-1)).toMatchObject({ method: "POST", ifMatch: null });
  });

  it("shows the warnings, and a date that has passed", async () => {
    const late = makeGoal({ name: "Liburan", targetDate: "2026-01-31", priority: 2 }, { id: SECOND_ID });
    await open({ goals: [makeGoal({ targetAllocation: { equity: "100" } }), late] });
    expect(card("Dana pendidikan").getByRole("list", { name: "Yang perlu diperiksa" })).toHaveTextContent("HORIZON_TOO_SHORT equity");
    expect(card("Liburan").getByText("Sudah lewat")).toBeInTheDocument();
    expect(card("Liburan").getByText("Pilih tanggal baru untuk menghitungnya")).toBeInTheDocument();
  });

  it("needs an active one to continue", async () => {
    await open({ goals: [makeGoal({}, { status: "paused" })] });
    expect(screen.getByText(/Belum ada tujuan yang aktif/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Lanjutkan" })).toBeNull();
  });

  it("reads every page of the list", async () => {
    const goals = Array.from({ length: 101 }, (_item, index) => makeGoal({ name: `Tujuan ${index}` }, { id: `00000000-0000-4000-8000-000000001${String(index).padStart(3, "0")}` }));
    await open({ goals });
    expect(screen.getAllByRole("article")).toHaveLength(101);
  }, 15_000);
});

function pick({ name, targetAmount, targetDate, priority, liquidityNeed, targetAllocation }: ReturnType<typeof makeGoal>) {
  return { name, targetAmount, targetDate, priority, liquidityNeed, targetAllocation };
}

it("recovers when the goals could not be loaded", async () => {
  const api = onboardingHandlers({ consents: ["privacy_notice", "disclaimer"], profile: { financial_baseline: true, risk_assessment: true, active_goal: true }, step: "goals" });
  server.use(...api.handlers);
  server.use(http.get("*/v1/goals", () => HttpResponse.error()));
  const user = userEvent.setup();
  renderPage(<Onboarding documents={documents} />, { landmark: false });
  expect(await screen.findByRole("alert")).toHaveTextContent("Tujuan belum dapat dimuat");
  server.use(...api.handlers);
  await user.click(screen.getByRole("button", { name: "Coba lagi" }));
  expect(await screen.findByRole("article", { name: "Dana pendidikan" })).toBeInTheDocument();
});

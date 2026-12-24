import { PROBLEM_CODES, type FinancialBaseline, type Goal } from "@iuno/contracts";
import { addMonths } from "@iuno/domain/goals";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast, Toaster } from "@/components/ui/toast";
import { formatDate, todayInJakarta } from "@/lib/format";
import { expectNoAxeViolations } from "@/test/axe";
import { baseline } from "@/test/fixtures";
import { inMonths, makeGoal } from "@/test/goal-handlers";
import { scenarios } from "@/test/handlers";
import { onboardingHandlers } from "@/test/onboarding-handlers";
import { problem } from "@/test/problems";
import { renderPage } from "@/test/render";
import { answerAll, assess } from "@/test/risk-profile-handlers";
import { server } from "@/test/server";
import Goals from "./goals";

type Sent = { method: string; path: string; key: string | null; ifMatch: string | null };

const LAPTOP = "00000000-0000-4000-8000-000000000102";
/** Nothing has a size in jsdom, so the currency and its number are told apart by any space. */
const text = (value: string) => new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s"));

/** Every change to a goal that the page sent, in order. */
let sent: Sent[];

beforeEach(() => { sent = []; });
afterEach(() => { act(() => { toast.dismiss(); }); });

async function open(goals: Goal[], { budget, level = 7 }: { budget?: FinancialBaseline | null; level?: number } = {}) {
  const api = onboardingHandlers({
    profile: { financial_baseline: budget !== null },
    ...(budget ? { baseline: budget } : {}),
    assessment: assess(answerAll(1), { maxInstrumentRiskLevel: level }),
    goals,
  });
  server.use(...api.handlers);
  server.events.removeAllListeners();
  server.events.on("request:start", ({ request }) => {
    const { pathname } = new URL(request.url);
    if (request.method !== "GET" && !pathname.endsWith("/projection")) sent.push({ method: request.method, path: pathname, key: request.headers.get("Idempotency-Key"), ifMatch: request.headers.get("If-Match") });
  });
  const view = renderPage(<><Goals /><Toaster /></>);
  await screen.findByRole("region", { name: "Arsip tujuan" });
  await waitFor(() => expect(document.querySelector("[data-slot='skeleton']")).toBeNull());
  return { user: userEvent.setup(), goal: api.state.goal, ...view };
}

const card = (name: string) => within(screen.getByRole("article", { name }));
const dialog = () => within(screen.getByRole("dialog"));
const choose = async (user: ReturnType<typeof userEvent.setup>, goal: string, action: string) => {
  await user.click(card(goal).getByRole("button", { name: `Tindakan lain untuk ${goal}` }));
  await user.click(await screen.findByRole("menuitem", { name: action }));
};
/** What a figure says under its name. */
const figure = (container: ReturnType<typeof within>, term: string) => container.getByText(term).closest("dt")!.parentElement!;

/** As when another device saved it: the page does not know. */
function changeElsewhere(goal: { goals: Goal[] }, id: string, change: Partial<Goal>) {
  goal.goals = goal.goals.map((item) => item.id === id ? { ...item, version: item.version + 1, ...change } : item);
}

describe("the list of goals", () => {
  it("invites to add the first goal when there is none, and shows it afterwards", async () => {
    const { user, goal, container } = await open([]);
    expect(screen.getByRole("heading", { name: "Belum ada tujuan" })).toBeVisible();
    expect(screen.queryByRole("article")).toBeNull();
    expect(screen.queryByRole("region", { name: "Semua tujuan aktif" })).toBeNull();
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole("button", { name: "Buat tujuan pertama" }));
    expect(screen.getByRole("dialog", { name: "Tujuan baru" })).toBeVisible();
    await user.type(dialog().getByRole("textbox", { name: "Nama tujuan" }), "Laptop baru");
    await user.type(dialog().getByRole("textbox", { name: "Target" }), "12000000");
    fireEvent.change(dialog().getByLabelText("Tanggal target"), { target: { value: inMonths(12) } });
    await user.click(dialog().getByRole("button", { name: "Simpan tujuan" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(card("Laptop baru").getByText(text("Rp 1.000.000"))).toBeVisible();
    expect(await screen.findByText("Tujuan tersimpan")).toBeVisible();
    expect(goal.saved).toHaveLength(1);
    // The button that opened the dialog belonged to the empty page.
    expect(screen.getByRole("button", { name: "Tambah tujuan" })).toHaveFocus();
  });

  it("shows how far each goal is and what it still needs", async () => {
    const { container } = await open([makeGoal({}, { fundedAmount: "3000000" })]);
    const pendidikan = card("Dana pendidikan");
    expect(pendidikan.getByText(text("Rp 3.000.000"))).toBeVisible();
    expect(pendidikan.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "25");
    expect(figure(pendidikan, "Kontribusi yang dibutuhkan")).toHaveTextContent(/Rp\s750\.000.*asumsi hasil investasi 0%/);
    expect(figure(pendidikan, "Tanggal target")).toHaveTextContent(formatDate(inMonths(12))!);
    expect(pendidikan.queryByText("Tercapai")).toBeNull();
    expect(pendidikan.queryByText("Terlambat")).toBeNull();
    expect(pendidikan.getByRole("link", { name: "Riwayat kontribusi Dana pendidikan" })).toHaveAttribute("href", `/portfolio?goal=${makeGoal().id}#transactions`);
    expect(screen.getByRole("link", { name: "Simulasi skenario" })).toHaveAttribute("href", "/portfolio/scenarios");
    await expectNoAxeViolations(container);
  });

  it("asks for a recommendation only for a goal that money can still go to", async () => {
    await open([makeGoal(), makeGoal({ name: "Terlambat sekali", targetDate: "2026-01-31" }, { id: LAPTOP })]);
    expect(card("Dana pendidikan").getByRole("link", { name: "Minta rekomendasi untuk Dana pendidikan" })).toHaveAttribute("href", `/recommendations/new?goal=${makeGoal().id}`);
    expect(card("Terlambat sekali").queryByRole("link", { name: /Minta rekomendasi/ })).toBeNull();
  });

  it("says that a goal is reached, also when more than the target is there", async () => {
    await open([makeGoal({}, { fundedAmount: "15000000" })]);
    const pendidikan = card("Dana pendidikan");
    expect(pendidikan.getByText("Tercapai")).toBeVisible();
    expect(pendidikan.getByText("125%")).toBeVisible();
    expect(pendidikan.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    expect(figure(pendidikan, "Kontribusi yang dibutuhkan")).toHaveTextContent(/Rp\s0.*Targetnya sudah terkumpul/);
  });

  it("says that a goal is late instead of inventing a contribution", async () => {
    await open([makeGoal({ targetDate: "2026-01-31" }, { fundedAmount: "3000000" })]);
    const late = card("Dana pendidikan");
    expect(late.getByText("Terlambat")).toBeVisible();
    expect(figure(late, "Kontribusi yang dibutuhkan")).toHaveTextContent(/—.*Pilih tanggal baru/);
    expect(figure(within(screen.getByRole("region", { name: "Semua tujuan aktif" })), "Kontribusi yang dibutuhkan per bulan")).toHaveTextContent(/Rp\s0.*Belum termasuk 1 tujuan yang tanggalnya sudah lewat/);
  });

  it("warns when the allocation does not fit the risk profile", async () => {
    await open([makeGoal({ targetAllocation: { equity: "100" }, targetDate: inMonths(120) }, {}, 3)], { level: 3 });
    expect(within(card("Dana pendidikan").getByRole("list", { name: "Yang perlu diperiksa" })).getAllByRole("listitem").length).toBeGreaterThan(0);
  });

  it("adds up the active goals and compares them with the budget", async () => {
    const goals = [
      makeGoal({}, { fundedAmount: "3000000.50" }),
      makeGoal({ name: "Laptop", targetAmount: "6000000" }, { id: LAPTOP }),
      // Paused: it asks for nothing now.
      makeGoal({ name: "Liburan", targetAmount: "90000000" }, { id: "00000000-0000-4000-8000-000000000103", status: "paused", fundedAmount: "1000000" }),
    ];
    const { unmount } = await open(goals, { budget: { ...baseline, investableBudget: "1000000" } });
    const totals = () => within(screen.getByRole("region", { name: "Semua tujuan aktif" }));
    expect(figure(totals(), "Terkumpul")).toHaveTextContent(/Rp\s3\.000\.000,50.*Masih kurang Rp\s14\.999\.999,50 untuk semua target/);
    expect(figure(totals(), "Kontribusi yang dibutuhkan per bulan")).toHaveTextContent(/Rp\s1\.249\.999,96.*Untuk 2 tujuan aktif/);
    expect(figure(totals(), "Budget investasi per bulan")).toHaveTextContent(/Rp\s1\.000\.000.*Kurang Rp\s249\.999,96 dari yang dibutuhkan/);
    unmount();

    const second = await open(goals, { budget: { ...baseline, investableBudget: "1250000" } });
    expect(figure(totals(), "Budget investasi per bulan")).toHaveTextContent("Cukup untuk semua tujuan aktif");
    second.unmount();

    await open(goals, { budget: null });
    expect(figure(totals(), "Budget investasi per bulan")).toHaveTextContent(/—.*belum diisi/);
  });

  it("does not count what one goal has too much for another", async () => {
    const reached = makeGoal({}, { fundedAmount: "15000000" });
    const { unmount } = await open([reached, makeGoal({ name: "Laptop", targetAmount: "6000000" }, { id: LAPTOP })]);
    const total = () => figure(within(screen.getByRole("region", { name: "Semua tujuan aktif" })), "Terkumpul");
    expect(total()).toHaveTextContent(/Rp\s15\.000\.000.*Masih kurang Rp\s6\.000\.000 untuk semua target/);
    unmount();
    await open([reached]);
    expect(total()).toHaveTextContent("Semua target sudah terkumpul");
  });

  it("offers to try again when the goals cannot be loaded", async () => {
    server.use(...scenarios.unavailable());
    renderPage(<Goals />);
    expect(await screen.findByRole("heading", { name: "Tujuan belum dapat dimuat" })).toBeVisible();
    expect(screen.queryByText("Belum ada tujuan")).toBeNull();
    expect(screen.getByRole("button", { name: "Tambah tujuan" })).toBeDisabled();

    server.use(...onboardingHandlers({ goals: [makeGoal()] }).handlers);
    await userEvent.setup().click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByRole("article", { name: "Dana pendidikan" })).toBeVisible();
  });
});

describe("changing a goal", () => {
  it("saves in the dialog and returns the focus to the button", async () => {
    const { user, goal } = await open([makeGoal({}, { fundedAmount: "3000000" })]);
    await user.click(card("Dana pendidikan").getByRole("button", { name: "Ubah Dana pendidikan" }));
    expect(screen.getByRole("dialog", { name: "Ubah tujuan" })).toBeVisible();
    const name = dialog().getByRole("textbox", { name: "Nama tujuan" });
    await user.clear(name);
    await user.type(name, "Kuliah");
    await user.click(dialog().getByRole("button", { name: "Simpan tujuan" }));

    expect(await screen.findByRole("article", { name: "Kuliah" })).toBeVisible();
    expect(sent).toEqual([{ method: "PUT", path: `/api/v1/goals/${makeGoal().id}`, key: expect.any(String), ifMatch: '"1"' }]);
    expect(goal.saved).toEqual([expect.objectContaining({ name: "Kuliah", status: "active" })]);
    expect(screen.getByRole("button", { name: "Ubah Kuliah" })).toHaveFocus();
  });

  it("keeps a paused goal paused, and drops what was typed on cancel", async () => {
    const { user, goal } = await open([makeGoal({}, { status: "paused" })]);
    await user.click(screen.getByRole("button", { name: "Ubah Dana pendidikan" }));
    await user.type(dialog().getByRole("textbox", { name: "Nama tujuan" }), " anak");
    await user.click(dialog().getByRole("button", { name: "Batal" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sent).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Ubah Dana pendidikan" }));
    expect(dialog().getByRole("textbox", { name: "Nama tujuan" })).toHaveValue("Dana pendidikan");
    await user.type(dialog().getByRole("textbox", { name: "Nama tujuan" }), " adik");
    await user.click(dialog().getByRole("button", { name: "Simpan tujuan" }));
    await waitFor(() => expect(goal.saved).toEqual([expect.objectContaining({ name: "Dana pendidikan adik", status: "paused" })]));
  });

  it("stays open while saving", async () => {
    const { user } = await open([makeGoal()]);
    server.use(http.put("*/v1/goals/:id", async () => { await delay("infinite"); }));
    await user.click(screen.getByRole("button", { name: "Ubah Dana pendidikan" }));
    await user.type(dialog().getByRole("textbox", { name: "Nama tujuan" }), " anak");
    await user.click(dialog().getByRole("button", { name: "Simpan tujuan" }));
    expect(await dialog().findByRole("button", { name: "Menyimpan…" })).toBeDisabled();
    await user.click(dialog().getByRole("button", { name: "Tutup dialog" }));
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog", { name: "Ubah tujuan" })).toBeVisible();
  });

  it("shows what changed elsewhere, then saves over it or takes it over", async () => {
    const { user, goal, container } = await open([makeGoal()]);
    await user.click(screen.getByRole("button", { name: "Ubah Dana pendidikan" }));
    changeElsewhere(goal, makeGoal().id, { targetAmount: "20000000", priority: 4 });
    // As on a real network, the error is on screen before the latest version is.
    server.use(http.get("*/v1/goals", async () => { await delay(100); }));
    const name = dialog().getByRole("textbox", { name: "Nama tujuan" });
    await user.clear(name);
    const shown: (string | null)[] = [];
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) { shown.push(this.textContent); });
    await user.type(name, "Kuliah{Enter}");

    const latest = within(await dialog().findByRole("region", { name: "Yang berubah di versi terbaru" }));
    // The name is at the top of a long form, and the answer at the bottom.
    expect(shown.at(-1)).toContain("Yang berubah di versi terbaru");
    expect(shown.at(-1)).toContain("Tujuan ini sudah diubah dari tempat lain");
    scrolled.mockRestore();
    expect(figure(latest, "Target")).toHaveTextContent(text("Rp 20.000.000"));
    expect(figure(latest, "Prioritas")).toHaveTextContent("4 · Kurang penting");
    expect(latest.queryByText("Nama tujuan")).toBeNull();
    expect(latest.queryByText("Tanggal target")).toBeNull();
    expect(dialog().getByRole("alert")).toBeVisible();
    expect(name).toHaveValue("Kuliah");
    expect(goal.saved).toEqual([]);
    await expectNoAxeViolations(container.ownerDocument.body);

    await user.click(latest.getByRole("button", { name: "Pakai versi terbaru" }));
    expect(name).toHaveValue("Dana pendidikan");
    expect(name).toHaveFocus();
    expect(dialog().getByRole("textbox", { name: "Target" })).toHaveValue("20.000.000");
    expect(dialog().queryByRole("region", { name: "Yang berubah di versi terbaru" })).toBeNull();
    expect(dialog().queryByRole("alert")).toBeNull();

    await user.type(name, " anak");
    await user.click(dialog().getByRole("button", { name: "Simpan tujuan" }));
    await waitFor(() => expect(goal.saved).toEqual([expect.objectContaining({ name: "Dana pendidikan anak", targetAmount: "20000000", priority: 4 })]));
    expect(sent.map(({ ifMatch }) => ifMatch)).toEqual(['"1"', '"2"']);
  });

  it("goes to the field that the API rejects", async () => {
    const { user } = await open([makeGoal()]);
    server.use(http.put("*/v1/goals/:id", ({ request }) => problem(request, 400, PROBLEM_CODES.validationError, "Tanggalnya sudah lewat.", {
      errors: [{ path: ["body", "targetDate"], code: "custom", message: "Pilih tanggal setelah hari ini." }],
    })));
    await user.click(screen.getByRole("button", { name: "Ubah Dana pendidikan" }));
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    await user.type(dialog().getByRole("textbox", { name: "Nama tujuan" }), " anak{Enter}");

    expect(await dialog().findByText("Pilih tanggal setelah hari ini.")).toBeVisible();
    expect(await dialog().findByRole("alert")).toBeVisible();
    expect(dialog().getByLabelText("Tanggal target")).toHaveFocus();
    expect(scrolled).not.toHaveBeenCalled();
    scrolled.mockRestore();
  });

  it("pauses, activates, and completes from the menu", async () => {
    const { user, goal } = await open([makeGoal({ targetAllocation: { cash: "40", bond_fund: "60" }, liquidityNeed: "500000" })]);
    await choose(user, "Dana pendidikan", "Jeda");
    expect(await card("Dana pendidikan").findByText("Dijeda")).toBeVisible();
    expect(await screen.findByText("Tujuan dijeda")).toBeVisible();
    // Everything else stays as it was.
    expect(goal.saved[0]).toEqual({ name: "Dana pendidikan", targetAmount: "12000000", targetDate: inMonths(12), priority: 1, liquidityNeed: "500000", targetAllocation: { cash: "40", bond_fund: "60" }, status: "paused" });
    expect(screen.getByRole("button", { name: "Tindakan lain untuk Dana pendidikan" })).toHaveFocus();

    await choose(user, "Dana pendidikan", "Aktifkan lagi");
    await waitFor(() => expect(card("Dana pendidikan").queryByText("Dijeda")).toBeNull());
    await choose(user, "Dana pendidikan", "Tandai selesai");
    expect(await card("Dana pendidikan").findByText("Selesai")).toBeVisible();
    expect(card("Dana pendidikan").queryByRole("button", { name: "Simulasi Dana pendidikan" })).toBeNull();
    expect(goal.saved.map((saved) => (saved as Goal).status)).toEqual(["paused", "active", "completed"]);
    expect(new Set(sent.map(({ key }) => key)).size).toBe(3);
  });

  it("does not change the status of a version that is gone, and shows the latest one", async () => {
    const { user, goal } = await open([makeGoal()]);
    changeElsewhere(goal, makeGoal().id, { name: "Kuliah" });
    await choose(user, "Dana pendidikan", "Jeda");
    expect(await screen.findByText("Dana pendidikan belum diubah")).toBeVisible();
    expect(card("Kuliah").queryByText("Dijeda")).toBeNull();
    expect(goal.saved).toEqual([]);
  });

  it("archives after asking, and restores from the archive", async () => {
    const { user, goal } = await open([makeGoal(), makeGoal({ name: "Laptop", priority: 2 }, { id: LAPTOP })]);
    await choose(user, "Dana pendidikan", "Arsipkan…");
    expect(screen.getByRole("dialog", { name: "Arsipkan Dana pendidikan?" })).toHaveAccessibleDescription(/bisa dipulihkan/);
    await user.click(dialog().getByRole("button", { name: "Batal" }));
    expect(sent).toEqual([]);
    expect(screen.getByRole("button", { name: "Tindakan lain untuk Dana pendidikan" })).toHaveFocus();

    await choose(user, "Dana pendidikan", "Arsipkan…");
    await user.click(dialog().getByRole("button", { name: "Arsipkan" }));
    await waitFor(() => expect(screen.queryByRole("article", { name: "Dana pendidikan" })).toBeNull());
    expect(sent).toEqual([{ method: "DELETE", path: `/api/v1/goals/${makeGoal().id}`, key: expect.any(String), ifMatch: '"1"' }]);
    expect(card("Laptop").getByText("Prioritas 2 · Penting")).toBeVisible();
    // Its button is gone.
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveFocus());

    await user.click(screen.getByRole("button", { name: "Tampilkan arsip" }));
    await user.click(await screen.findByRole("button", { name: "Pulihkan Dana pendidikan" }));
    expect(await screen.findByRole("article", { name: "Dana pendidikan" })).toBeVisible();
    expect(screen.getByText("Arsipnya kosong.")).toBeVisible();
    expect(goal.saved).toEqual([expect.objectContaining({ name: "Dana pendidikan", status: "active" })]);
    expect(screen.getByRole("button", { name: "Sembunyikan arsip" })).toHaveFocus();
  });

  it("does not archive a version that is gone", async () => {
    const { user, goal } = await open([makeGoal()]);
    changeElsewhere(goal, makeGoal().id, { name: "Kuliah" });
    await choose(user, "Dana pendidikan", "Arsipkan…");
    await user.click(dialog().getByRole("button", { name: "Arsipkan" }));
    expect(await screen.findByText("Dana pendidikan belum diarsipkan")).toBeVisible();
    expect(screen.getByRole("article", { name: "Kuliah" })).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("simulating a plan", () => {
  const panel = (name: string) => within(dialog().getByRole("region", { name }));
  const contribution = () => dialog().getByRole("textbox", { name: /^Kontribusi per bulan/ });
  const openSimulation = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole("button", { name: "Simulasi Dana pendidikan" }));
    await dialog().findByText(/target ini/);
  };

  it("puts another contribution next to the plan as it is, and changes nothing", async () => {
    const { user, goal, container } = await open([makeGoal()]);
    await openSimulation(user);
    expect(contribution()).toHaveValue("1.000.000");
    expect(dialog().getByRole("status")).toHaveTextContent(text(`Dengan Rp 1.000.000 per bulan, target ini tercapai sekitar ${formatDate(inMonths(12))}.`));

    await user.clear(contribution());
    await user.type(contribution(), "500000");
    await waitFor(() => expect(figure(panel("Simulasi"), "Terkumpul saat itu")).toHaveTextContent(text("Rp 6.000.000")));
    expect(figure(panel("Simulasi"), "Kekurangan")).toHaveTextContent(text("Rp 6.000.000"));
    expect(figure(panel("Sekarang"), "Kontribusi per bulan")).toHaveTextContent(text("Rp 1.000.000"));
    expect(figure(panel("Sekarang"), "Terkumpul saat itu")).toHaveTextContent(text("Rp 12.000.000"));
    expect(figure(panel("Simulasi"), "Asumsi hasil per tahun")).toHaveTextContent("0%");
    expect(dialog().getByRole("status")).toHaveTextContent(new RegExp(`kurang Rp\\s6\\.000\\.000 pada ${formatDate(inMonths(12))} dan baru tercapai sekitar ${formatDate(inMonths(24))}`));
    expect(dialog().getByText(/bukan janji hasil/)).toBeVisible();
    await expectNoAxeViolations(container.ownerDocument.body);

    await user.click(dialog().getByRole("button", { name: "Tutup dialog" }));
    expect(sent).toEqual([]);
    expect(goal.goals).toEqual([makeGoal()]);
    expect(screen.getByRole("button", { name: "Simulasi Dana pendidikan" })).toHaveFocus();
  });

  it("follows the sliders, and asks the API once per move", async () => {
    const { user, goal } = await open([makeGoal()]);
    await openSimulation(user);
    const before = goal.projected.length;
    const slider = dialog().getByRole("slider", { name: "Geser kontribusi per bulan" });
    for (const value of ["60", "70", "75"]) fireEvent.change(slider, { target: { value } });
    expect(contribution()).toHaveValue("1.500.000");
    expect(slider).toHaveAttribute("aria-valuetext", expect.stringMatching(text("Rp 1.500.000")));
    await waitFor(() => expect(dialog().getByRole("status")).toHaveTextContent(formatDate(inMonths(8))!));

    fireEvent.change(dialog().getByRole("slider", { name: "Geser tanggal target" }), { target: { value: "24" } });
    expect(dialog().getByLabelText("Tanggal target")).toHaveValue(inMonths(24));
    await waitFor(() => expect(figure(panel("Simulasi"), "Tanggal target")).toHaveTextContent(formatDate(inMonths(24))!));
    expect(goal.projected.slice(before)).toEqual([
      { monthlyContribution: "1500000", targetDate: inMonths(12), annualReturnPercent: "0" },
      { monthlyContribution: "1500000", targetDate: inMonths(24), annualReturnPercent: "0" },
    ]);
  });

  it("shows the assumed return next to the result", async () => {
    const { user, goal } = await open([makeGoal()]);
    await openSimulation(user);
    const rate = dialog().getByRole("textbox", { name: "Asumsi hasil investasi per tahun" });
    await user.clear(rate);
    await user.type(rate, "4,5");
    await waitFor(() => expect(figure(panel("Simulasi"), "Asumsi hasil per tahun")).toHaveTextContent("4,5%"));
    expect(figure(panel("Sekarang"), "Asumsi hasil per tahun")).toHaveTextContent("0%");
    expect(goal.projected.at(-1)).toMatchObject({ annualReturnPercent: "4.5" });
  });

  it("explains what cannot be calculated instead of showing an old result", async () => {
    const { user } = await open([makeGoal()]);
    await openSimulation(user);
    const rate = dialog().getByRole("textbox", { name: "Asumsi hasil investasi per tahun" });
    await user.clear(rate);
    await user.type(rate, "25");
    expect(rate).toBeInvalid();
    expect(rate).toHaveAccessibleDescription(/dari 0 sampai 20/);
    expect(await panel("Simulasi").findByText(/Perbaiki isiannya/)).toBeVisible();
    expect(dialog().getByRole("status")).toBeEmptyDOMElement();

    fireEvent.change(dialog().getByLabelText("Tanggal target"), { target: { value: todayInJakarta() } });
    expect(dialog().getByLabelText("Tanggal target")).toHaveAccessibleDescription(/setelah hari ini/);
    expect(panel("Sekarang").getByText("Terkumpul saat itu")).toBeVisible();
  });

  it("starts without a plan when the date has passed", async () => {
    const { user, goal } = await open([makeGoal({ targetDate: "2026-01-31" })]);
    await user.click(screen.getByRole("button", { name: "Simulasi Dana pendidikan" }));
    expect(panel("Sekarang").getByText(/sudah lewat/)).toBeVisible();
    expect(panel("Simulasi").getByText(/Pilih tanggal target/)).toBeVisible();
    expect(goal.projected).toEqual([]);

    fireEvent.change(dialog().getByLabelText("Tanggal target"), { target: { value: inMonths(10) } });
    await waitFor(() => expect(figure(panel("Simulasi"), "Kontribusi per bulan")).toHaveTextContent(text("Rp 1.200.000")));
    // The goal keeps its date, so there is still no plan to compare with.
    expect(dialog().queryByRole("alert")).toBeNull();
    expect(panel("Sekarang").getByText(/sudah lewat/)).toBeVisible();
  });

  it("offers to try again when the API does not answer", async () => {
    const { user } = await open([makeGoal()]);
    server.use(http.post("*/v1/goals/:id/projection", () => HttpResponse.error()));
    await user.click(screen.getByRole("button", { name: "Simulasi Dana pendidikan" }));
    expect(await dialog().findByRole("alert")).toHaveTextContent("Simulasi belum dapat dihitung.");
    server.use(...onboardingHandlers({ goals: [makeGoal()] }).handlers);
    await user.click(dialog().getByRole("button", { name: "Coba lagi" }));
    expect(await dialog().findByText(/target ini tercapai/)).toBeVisible();
    expect(dialog().queryByRole("alert")).toBeNull();
  });

  it("warns when the simulated date no longer fits the allocation", async () => {
    const { user } = await open([makeGoal({ targetAllocation: { equity: "100" }, targetDate: inMonths(120) })]);
    await openSimulation(user);
    expect(dialog().queryByRole("list", { name: "Yang perlu diperiksa" })).toBeNull();
    fireEvent.change(dialog().getByLabelText("Tanggal target"), { target: { value: addMonths(todayInJakarta(), 6) } });
    expect(await dialog().findByRole("list", { name: "Yang perlu diperiksa" })).toBeVisible();
  });
});

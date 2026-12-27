import "fake-indexeddb/auto";
import { PROBLEM_CODES, type DataHealth, type SystemHealth } from "@iuno/contracts";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/components/ui/toast";
import { expectNoAxeViolations } from "@/test/axe";
import { HEALTHY_DATA, HEALTHY_SYSTEM, healthHandlers, makeFailedJob, makeProvider, withFailedJobs } from "@/test/health-handlers";
import { problem } from "@/test/problems";
import { depositOf, leaveChange, prepareDevice } from "@/test/queue";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { SystemHealth as Page } from "./system-health";

const READY = "*/v1/ready";
const LATER = "2026-12-27T09:00:00.000Z";

beforeEach(prepareDevice);

function start(initial: Parameters<typeof healthHandlers>[0] = {}) {
  const { state, handlers } = healthHandlers(initial);
  server.use(...handlers);
  const user = userEvent.setup();
  const page = renderPage(<><Page /><Toaster /></>);
  const checkAgain = () => user.click(screen.getByRole("button", { name: "Cek sekarang" }));
  return { state, user, checkAgain, ...page };
}
const heading = (name: string | RegExp) => screen.findByRole("heading", { name, level: 2 });
const region = async (name: string | RegExp) => within(await screen.findByRole("region", { name }));
/** One entry of the list with everything that needs a look. */
const entry = async (title: string | RegExp, list = "Yang perlu dilihat") => within((await (await region(list)).findByRole("heading", { name: title, level: 3 })).closest("li")!);
const system = (overrides: Partial<SystemHealth>): SystemHealth => ({ ...HEALTHY_SYSTEM, ...overrides });
const data = (overrides: Partial<DataHealth>): DataHealth => ({ ...HEALTHY_DATA, ...overrides });

describe("when everything works", () => {
  it("says so for each part, and when that was checked", async () => {
    const { container } = start();
    expect(await heading("Semua berjalan baik")).toBeVisible();
    expect(screen.getByText(/^Dicek/)).toBeVisible();
    expect(screen.queryByRole("region", { name: "Yang perlu dilihat" })).toBeNull();
    for (const part of ["Harga dan data", "Pekerjaan latar belakang", "Sinkronisasi", "AI"]) expect((await region(part)).getByText("Baik")).toBeVisible();
    const prices = await region("Harga dan data");
    expect(prices.getByText(/^Dalam 7 hari/)).toHaveTextContent("Dalam 7 hari: 40 harga didapat, 0 perlu dicek, 0 kali gagal. Hari ini 5 dari 20 panggilan terpakai.");
    expect(prices.getByText("3 instrumen, per 20 Des 2026 sampai 26 Des 2026.")).toBeVisible();
    expect(prices.getByText(/^Indikator ekonomi/)).toHaveTextContent("2 terkini, 2 belum dicatat.");
    expect((await region("AI")).getByText(/^Terpakai bulan ini/)).toHaveTextContent(/Rp\s15\.000 dari Rp\s75\.000/);
    await expectNoAxeViolations(container);
  });

  it("does not call it a problem that the user turned AI off", async () => {
    start({ system: system({ ai: { ...HEALTHY_SYSTEM.ai, obstacle: "turned_off" } }) });
    expect(await heading("Semua berjalan baik")).toBeVisible();
    const ai = await region("AI");
    expect(ai.getByText("Tidak aktif")).toBeVisible();
    expect(ai.getByText(/^AI sedang kamu matikan/)).toBeVisible();
  });

  it("tells apart what was never set up on this server", async () => {
    start({ system: system({ degraded: ["ai_unavailable", "journal_unavailable", "push_unavailable"], ai: { ...HEALTHY_SYSTEM.ai, obstacle: "not_configured" } }) });
    expect(await heading("Semua berjalan baik")).toBeVisible();
    expect((await entry("AI", "Belum disiapkan di server")).getByText(/OPENAI_API_KEY/)).toBeVisible();
    expect((await entry(/^Jurnal/, "Belum disiapkan di server")).getByText(/JOURNAL_ENCRYPTION_KEYS/)).toBeVisible();
    expect((await entry("Notifikasi ke perangkat", "Belum disiapkan di server")).getByText(/pnpm push:create-key/)).toBeVisible();
    expect((await region("AI")).getByText("Belum disiapkan")).toBeVisible();
  });
});

describe("when some of it does not work", () => {
  it("says what each problem means for the user and what helps", async () => {
    const { container } = start({
      data: data({
        providers: [makeProvider({ status: "paused", lastFailureAt: LATER, lastFailure: "UNAVAILABLE", pausedUntil: LATER })],
        prices: { ...HEALTHY_DATA.prices, validCount: 0, staleCount: 2, missingCount: 1, heldCount: 1 },
        indicators: HEALTHY_DATA.indicators.map((item) => item.indicator === "bi_rate" ? { ...item, status: "stale" as const } : item),
        refresh: { status: "paused", availableAt: LATER, lastFinishedAt: null },
      }),
      system: system({
        degraded: ["background_work_stopped", "price_source_down", "ai_unavailable"],
        sync: { conflictCount: 2, oldestConflictAt: "2026-12-25T03:00:00.000Z", rejected: [{ code: "PORTFOLIO_CONFLICT", count: 3, latestAt: "2026-12-26T03:00:00.000Z" }] },
        ai: { ...HEALTHY_SYSTEM.ai, obstacle: "budget_used_up", budget: { limit: "75000", used: "74900", uncertain: "0", remaining: "100" } },
      }),
    });
    expect(await heading("7 hal perlu dilihat")).toBeVisible();
    expect((await entry("Pekerjaan latar belakang berhenti")).getByText(/^Harga tidak diperbarui otomatis/)).toBeVisible();
    const source = await entry("Sumber harga sedang bermasalah");
    expect(source.getByText(/bertanya lagi sendiri setelah/)).toHaveTextContent("27 Des 2026, 16.00");
    expect(source.getByRole("link", { name: "catat harganya sendiri" })).toHaveAttribute("href", "/settings/data-sources");
    expect((await entry("Budget AI bulan ini habis")).getByRole("link", { name: "naikkan sekarang" })).toHaveAttribute("href", "/settings/ai");
    expect((await entry("2 perubahan bentrok dengan data di server")).getByRole("link", { name: "Pilih versinya" })).toHaveAttribute("href", "/sync");
    expect((await entry("3 instrumen tidak punya harga terkini")).getByText(/rekomendasi melewatinya/)).toBeVisible();
    await entry("1 harga otomatis perlu dicek");
    await entry("1 indikator ekonomi perlu diperbarui");

    for (const part of ["Harga dan data", "Pekerjaan latar belakang", "Sinkronisasi", "AI"]) expect((await region(part)).getByText("Perlu dilihat")).toBeVisible();
    expect((await region("Sinkronisasi")).getByText(/^Penolakan terakhir/)).toHaveTextContent("PORTFOLIO_CONFLICT (3)");
    await expectNoAxeViolations(container);
  });

  it.each([
    ["is out of reach", "unavailable", "memilih model cadangan"],
    ["has no money left on the account", "quota_exhausted", "Periksa akun dan API key-nya"],
    ["fails in a way this page does not know", "brand_new", "kendala brand_new"],
  ])("tells what to do when the AI provider %s", async (_name, code, text) => {
    start({ system: system({ degraded: ["ai_provider_failing"], ai: { ...HEALTHY_SYSTEM.ai, failures: [{ code, count: 2, latestAt: LATER }] } }) });
    const failing = await entry("OpenAI sedang tidak menjawab");
    expect(failing.getByText(/^Permintaan terakhir gagal/)).toHaveTextContent(text);
    expect((await region("AI")).getByText(/^Modelnya/)).toHaveTextContent("Dalam 7 hari terakhir 2 permintaan gagal");
  });

  it("knows what this device could not send", async () => {
    await leaveChange({ entity: "transaction", data: depositOf("1000") });
    await leaveChange({ entity: "transaction", data: depositOf("2000") }, {});
    start();
    expect((await entry("1 perubahan di perangkat ini ditolak server")).getByRole("link", { name: "Perbaiki isinya" })).toHaveAttribute("href", "/sync");
    const sync = await region("Sinkronisasi");
    expect(sync.getByText("Menunggu di perangkat ini").nextSibling).toHaveTextContent("1");
    expect(sync.getByText("Ditolak di perangkat ini").nextSibling).toHaveTextContent("1");
  });
});

describe("work in the background that failed", () => {
  it("can be tried again, and says how that ended", async () => {
    const [mine, other] = [makeFailedJob({ errorCode: "TIMEOUT" }), makeFailedJob({ type: "record_portfolio_values" })];
    const { state, user, checkAgain } = start({ system: withFailedJobs(mine, other) });
    const summary = await entry("2 pekerjaan gagal");
    expect(summary.getByText(/^Pengingat target harga/)).toHaveTextContent("Grafik nilai portofolio belum lengkap");
    expect(summary.getByRole("link", { name: "Lihat dan coba lagi" })).toHaveAttribute("href", "#failed-jobs");

    const jobs = await region("Pekerjaan latar belakang");
    expect(jobs.getByText(/Kode TIMEOUT/)).toHaveTextContent("setelah 5 kali dicoba");
    await user.click(jobs.getByRole("button", { name: "Coba lagi: Pemeriksaan pantauan" }));
    await waitFor(() => expect(jobs.getByText("Pemeriksaan pantauan sedang dicoba lagi…")).toBeVisible());
    expect(state.retried).toEqual([mine.id]);
    expect(await heading("Pekerjaan latar belakang")).toHaveFocus();
    expect(jobs.queryByRole("button", { name: "Coba lagi: Pemeriksaan pantauan" })).toBeNull();

    state.system = withFailedJobs(other);
    await checkAgain();
    expect(await jobs.findByText("Pemeriksaan pantauan berhasil.")).toBeVisible();
    state.system = withFailedJobs({ ...mine, attempts: 6, retry: "too_soon", retryAvailableAt: LATER }, other);
    await checkAgain();
    expect(await jobs.findByText("Pemeriksaan pantauan gagal lagi.")).toBeVisible();
    const again = jobs.getByRole("button", { name: "Coba lagi: Pemeriksaan pantauan" });
    expect(again).toHaveAttribute("aria-disabled", "true");
    expect(jobs.getByText(/Bisa dicoba lagi setelah/)).toBeVisible();
    await user.click(again);
    expect(state.retried).toHaveLength(1);
  });

  it("shows why it could not be tried again", async () => {
    const job = makeFailedJob();
    const { user } = start({ system: withFailedJobs(job) });
    server.use(http.post("*/v1/system-health/jobs/:id/retry", ({ request }) => problem(request, 429, PROBLEM_CODES.rateLimitExceeded, "Tunggu.", { retryAfter: 40 })));
    await user.click(await screen.findByRole("button", { name: "Coba lagi: Pemeriksaan pantauan" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Coba lagi dalam 40 detik.");
  });

  it("copies the trace ID, or says that it could not", async () => {
    const job = makeFailedJob();
    const { user } = start({ system: withFailedJobs(job) });
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValueOnce().mockRejectedValueOnce(new Error("not allowed"));
    const copy = await screen.findByRole("button", { name: "Salin trace ID: Pemeriksaan pantauan" });
    await user.click(copy);
    expect(writeText).toHaveBeenCalledWith(`job:${job.id}`);
    expect(await screen.findByText("Trace ID tersalin")).toBeVisible();
    await user.click(copy);
    expect(await screen.findByText("Trace ID belum tersalin")).toBeVisible();
    expect(screen.getByText(job.traceId)).toBeVisible();
  });

  it("keeps apart what cannot or need not be tried again", async () => {
    const { user } = start({ system: withFailedJobs(
      makeFailedJob({ type: "refresh_prices", recoveredAt: LATER }), makeFailedJob({ type: "create_recommendation", retry: "ask_again" }), makeFailedJob({ type: "from_the_future", retry: "pointless" }),
    ) });
    expect(await heading("Semua berjalan baik")).toBeVisible();
    const jobs = await region("Pekerjaan latar belakang");
    await user.click(jobs.getByText("3 kegagalan yang tidak perlu dicoba lagi di sini"));
    expect(jobs.getByText(/^Sudah berhasil lagi pada/)).toBeVisible();
    expect(jobs.getByRole("link", { name: "Buka Rekomendasi" })).toHaveAttribute("href", "/recommendations");
    expect(jobs.getByRole("heading", { name: "Pekerjaan from_the_future" })).toBeVisible();
    expect(jobs.queryByRole("button", { name: /^Coba lagi/ })).toBeNull();
  });

  it("shows the first five of many", async () => {
    const { user } = start({ system: withFailedJobs(...Array.from({ length: 7 }, () => makeFailedJob({ type: "push_notification" }))) });
    const jobs = await region("Pekerjaan latar belakang");
    expect(jobs.getAllByRole("button", { name: /^Coba lagi/ })).toHaveLength(5);
    await user.click(jobs.getByRole("button", { name: "Tampilkan 2 lainnya" }));
    expect(jobs.getAllByRole("button", { name: /^Coba lagi/ })).toHaveLength(7);
  });
});

describe("asking for new prices", () => {
  it("starts once, and shows the new state when it is done", async () => {
    const { state, user, checkAgain, queryClient } = start();
    const prices = await region("Harga dan data");
    await user.click(prices.getByRole("button", { name: "Perbarui harga sekarang" }));
    const busy = await prices.findByRole("button", { name: "Memperbarui harga…" });
    expect(prices.getByRole("status")).toHaveTextContent("Iuno sedang bertanya ke sumbernya.");
    await user.click(busy);
    expect(state.refreshes).toBe(1);

    const refreshed = vi.spyOn(queryClient, "invalidateQueries");
    state.data = data({ refresh: { status: "too_soon", availableAt: LATER, lastFinishedAt: "2026-12-27T08:45:00.000Z" } });
    await checkAgain();
    await waitFor(() => expect(prices.getByRole("status")).toHaveTextContent("Bisa diminta lagi setelah 27 Des 2026, 16.00"));
    expect(refreshed.mock.calls.map(([filters]) => filters?.queryKey?.[0])).toEqual(expect.arrayContaining(["prices", "portfolio", "instruments"]));
    await user.click(prices.getByRole("button", { name: "Perbarui harga sekarang" }));
    expect(state.refreshes).toBe(1);
  });

  it("only offers it when a source can be asked", async () => {
    start({ data: data({ providers: [], refresh: { status: "no_source", availableAt: null, lastFinishedAt: null } }) });
    const prices = await region("Harga dan data");
    expect(prices.getByText(/^Belum ada sumber otomatis/)).toBeVisible();
    expect(prices.queryByRole("button")).toBeNull();
  });
});

describe("when the check itself fails", () => {
  it("does not say that everything works, and still shows the rest", async () => {
    const { state, user, container } = start({ system: system({ degraded: ["push_unavailable"] }) });
    state.data = undefined;
    expect(await heading("Sebagian belum bisa dicek")).toBeVisible();
    const prices = await region("Harga dan data");
    expect(prices.getByText("Belum bisa dicek")).toBeVisible();
    expect(prices.getByRole("alert")).toHaveTextContent("Layanan Iuno sedang tidak tersedia");
    expect((await region("Pekerjaan latar belakang")).getByText("Baik")).toBeVisible();
    await expectNoAxeViolations(container);

    state.data = HEALTHY_DATA;
    await user.click(prices.getByRole("button", { name: "Cek lagi" }));
    expect(await heading("Semua berjalan baik")).toBeVisible();
  });

  it("knows about this device even when both fail", async () => {
    await leaveChange({ entity: "transaction", data: depositOf("1000") });
    const { state } = start();
    state.data = undefined;
    state.system = undefined;
    expect(await heading("Pekerjaan latar belakang dan AI")).toBeVisible();
    const sync = await region("Sinkronisasi");
    expect(sync.getByText("Belum bisa dicek")).toBeVisible();
    await waitFor(() => expect(sync.getByText("Menunggu di perangkat ini").nextSibling).toHaveTextContent("1"));
    expect(sync.getByText("Bentrok di server").nextSibling).toHaveTextContent("—");
    expect(await heading("Sebagian belum bisa dicek")).toBeVisible();
  });

  it("marks what it knew before as old", async () => {
    const { state, checkAgain } = start();
    expect(await heading("Semua berjalan baik")).toBeVisible();
    state.system = undefined;
    await checkAgain();
    expect(await heading("Sebagian belum bisa dicek")).toBeVisible();
    const jobs = await region("Pekerjaan latar belakang");
    expect(jobs.getByText("Belum bisa dicek")).toBeVisible();
    expect(jobs.getByText(/^Pemeriksaan terbaru belum berhasil/)).toHaveTextContent("27 Des 2026, 10.00");
  });

  it.each([
    ["the API is down", () => new HttpResponse("Internal Server Error", { status: 500 }), "Layanan tidak tersambung"],
    ["the database is down", (request: Request) => problem(request, 503, PROBLEM_CODES.serviceUnavailable, "Database tidak menjawab."), "Database tidak tersambung"],
  ])("says when %s, and checks again", async (_name, answer, text) => {
    let isDown = true;
    const { state, checkAgain } = start();
    server.use(http.get(READY, ({ request }) => isDown ? answer(request) : undefined));
    await checkAgain();
    expect(await heading(text)).toBeVisible();
    expect(screen.getByText(/^Data belum bisa dimuat atau disimpan/)).toBeVisible();
    // What was known before the connection was lost stays, with its age.
    expect(screen.queryByRole("alert")).toBeNull();
    isDown = false;
    await act(async () => { state.system = HEALTHY_SYSTEM; });
    await checkAgain();
    expect(await heading("Semua berjalan baik")).toBeVisible();
  });
});

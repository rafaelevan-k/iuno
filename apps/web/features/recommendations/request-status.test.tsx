import { PROBLEM_CODES, type Recommendation, type RecommendationJob } from "@iuno/contracts";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { useEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toast, Toaster } from "@/components/ui/toast";
import { expectNoAxeViolations } from "@/test/axe";
import { FakeEventSource, installFakeEventSource } from "@/test/event-source";
import { problem } from "@/test/problems";
import { jobAfter, jobEvents, makeRecommendation, RECOMMENDATION_ID, recommendationHandlers } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import RequestStatus from "./request-status";
import { WatchedRequests } from "./watched-requests";

installFakeEventSource();
const record = recordRequests();

const done = { type: "completed", recommendationId: RECOMMENDATION_ID } as const;
const ALL = ["data", "eligibility", "scoring", "allocation", "explanation", "validation"] as const;
const finished = jobEvents(...ALL, done);

/** The page of a request, or another page for `null`, in the same visit. */
let show: (id: string | null) => void;
function Visit({ start }: { start: string }) {
  const [id, setId] = useState<string | null>(start);
  useEffect(() => { show = (next) => act(() => setId(next)); }, []);
  return <>{id === null ? <h1>Halaman lain</h1> : <RequestStatus key={id} id={id} />}<WatchedRequests /><Toaster /></>;
}

async function open(job: RecommendationJob, recommendations: Recommendation[] = [makeRecommendation()]) {
  const { state, handlers } = recommendationHandlers({ jobs: [job], recommendations });
  server.use(...handlers);
  window.history.replaceState(null, "", `/recommendations/requests/${job.id}`);
  const view = renderPage(<Visit start={job.id} />);
  await screen.findByRole("list", { name: "Tahap analisis" });
  return { user: userEvent.setup(), state, stream: FakeEventSource.opened.at(-1), ...view };
}

/** Each stage with what it says about itself. */
const stages = () => within(screen.getByRole("list", { name: "Tahap analisis" })).getAllByRole("listitem").map((item) => item.querySelector("p")!.lastElementChild!.textContent);
const announced = () => screen.getByRole("status", { busy: false }).textContent;
const expectAnnounced = (text: string) => waitFor(() => expect(announced()).toBe(text));
const heading = (name: string) => screen.findByRole("heading", { level: 1, name });

afterEach(() => { act(() => { toast.dismiss(); }); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("following a request", () => {
  it("shows and announces the stages that really began, without a percentage", async () => {
    const { container, stream } = await open(jobAfter([]));
    await expectAnnounced("Menunggu giliran.");
    expect(stages()).toEqual(Array(6).fill("Menunggu"));
    expect(stream!.url).toMatch(/\/v1\/recommendation-jobs\/[^/]+\/events$/);
    stream!.send(...jobEvents("data", "eligibility", "scoring"));
    await expectAnnounced("Tahap 3 dari 6: Memberi skor.");
    expect(stages()).toEqual(["Selesai", "Selesai", "Sedang berjalan", "Menunggu", "Menunggu", "Menunggu"]);
    expect(within(screen.getByRole("list", { name: "Tahap analisis" })).getAllByRole("listitem").filter((item) => item.getAttribute("aria-current") === "step")).toHaveLength(1);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(document.body).not.toHaveTextContent("%");
    await expectNoAxeViolations(container);
  });

  it("shows the outcome as soon as the last event arrives, and hangs up", async () => {
    const { stream } = await open(jobAfter([]));
    stream!.send(...finished);
    await expectAnnounced("Tidak perlu membeli apa pun sekarang. Simpan uang ini.");
    expect(await heading("Analisisnya selesai")).toBeVisible();
    expect(stages()).toEqual(Array(6).fill("Selesai"));
    expect(stream!.readyState).toBe(FakeEventSource.CLOSED);
    expect(screen.getByRole("link", { name: "Lihat penjelasan lengkap" })).toHaveAttribute("href", `/recommendations/${RECOMMENDATION_ID}`);
    expect(screen.queryByRole("button", { name: "Batalkan" })).toBeNull();
    expect(FakeEventSource.opened).toHaveLength(1);
  });

  it("goes on after an interruption, without counting anything twice", async () => {
    const { stream, state } = await open(jobAfter(jobEvents("data", "eligibility")));
    const asked = record.loaded.length;
    stream!.interrupt();
    stream!.send(...jobEvents("data", "eligibility", "scoring"));
    await expectAnnounced("Tahap 3 dari 6: Memberi skor.");
    stream!.interrupt();
    stream!.interrupt();
    stream!.send(...jobEvents("data", "eligibility", "scoring", "allocation").slice(3));
    await expectAnnounced("Tahap 4 dari 6: Membagi uang.");
    expect(stream!.readyState).not.toBe(FakeEventSource.CLOSED);
    expect(record.loaded).toHaveLength(asked);
    expect(state.jobs[0]!.events).toHaveLength(2);
  });

  it("asks for the whole story when an event is missing", async () => {
    const { stream, state } = await open(jobAfter(jobEvents("data")));
    const events = jobEvents("data", "eligibility", "scoring");
    state.jobs = [jobAfter(events)];
    stream!.send(events[2]!);
    await expectAnnounced("Tahap 3 dari 6: Memberi skor.");
  });

  it("says that it starts over, and why", async () => {
    const { stream } = await open(jobAfter([]));
    stream!.send(...jobEvents("data", "eligibility", { type: "retrying", reason: "timeout" }));
    await expectAnnounced("Menunggu giliran. Percobaan ke-2, karena yang sebelumnya terlalu lama.");
    expect(stages()).toEqual(Array(6).fill("Menunggu"));
    stream!.send(...jobEvents("data", "eligibility", { type: "retrying", reason: "timeout" }, "data", { type: "retrying", reason: "error" }, "data").slice(3));
    await expectAnnounced("Tahap 1 dari 6: Mengumpulkan data. Percobaan ke-3, karena yang sebelumnya mengalami kendala teknis.");
  });

  it("does not go back when an older answer arrives late", async () => {
    let answer = () => {};
    const { stream, queryClient, state } = await open(jobAfter(jobEvents("data")));
    const old = state.jobs[0]!;
    server.use(http.get("*/v1/recommendation-jobs/:id", async () => {
      await new Promise<void>((resolve) => { answer = resolve; });
      return HttpResponse.json(old);
    }));
    const refetched = act(() => queryClient.invalidateQueries());
    stream!.send(...jobEvents("data", "eligibility", "scoring"));
    await waitFor(() => { answer(); expect(queryClient.isFetching()).toBe(0); });
    await refetched;
    await expectAnnounced("Tahap 3 dari 6: Memberi skor.");
  });
});

describe("without a stream", () => {
  it.each([
    ["the server refuses it", (stream: FakeEventSource) => stream.refuse()],
    ["it keeps breaking", (stream: FakeEventSource) => { stream.interrupt(); stream.interrupt(); stream.interrupt(); }],
    ["it sends something else", (stream: FakeEventSource) => stream.sendText("<html>")],
  ])("asks again and again when %s", async (_name, breakIt) => {
    const { stream, state } = await open(jobAfter(jobEvents("data")));
    breakIt(stream!);
    expect(stream!.readyState).toBe(FakeEventSource.CLOSED);
    state.jobs = [jobAfter(jobEvents(...ALL))];
    await waitFor(() => expect(announced()).toBe("Tahap 6 dari 6: Memeriksa hasil."), { timeout: 4_000 });
    state.jobs = [jobAfter(finished)];
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Analisisnya selesai"), { timeout: 4_000 });
    expect(FakeEventSource.opened).toHaveLength(1);
  });

  it("works in a browser that has none", async () => {
    vi.stubGlobal("EventSource", undefined);
    const { state } = await open(jobAfter([]));
    state.jobs = [jobAfter(jobEvents("data"))];
    await waitFor(() => expect(announced()).toBe("Tahap 1 dari 6: Mengumpulkan data."), { timeout: 4_000 });
  });

  it("says so when the status cannot be loaded, and goes on by itself", async () => {
    const { stream, state } = await open(jobAfter(jobEvents("data")));
    server.use(http.get("*/v1/recommendation-jobs/:id", ({ request }) => problem(request, 503, PROBLEM_CODES.serviceUnavailable, "Down.")));
    stream!.refuse();
    expect(await screen.findByText(/Status terbaru belum dapat dimuat/, {}, { timeout: 4_000 })).toBeVisible();
    await expectAnnounced("Tahap 1 dari 6: Mengumpulkan data.");
    server.use(http.get("*/v1/recommendation-jobs/:id", () => HttpResponse.json(state.jobs[0])));
    state.jobs = [jobAfter(finished)];
    expect(await screen.findByRole("heading", { level: 1, name: "Analisisnya selesai" }, { timeout: 4_000 })).toBeVisible();
    expect(screen.queryByText(/Status terbaru belum dapat dimuat/)).toBeNull();
  });
});

describe("how it can end", () => {
  const failed = (reason: "timeout" | "error") => jobAfter(jobEvents("data", "eligibility", { type: "failed", reason }));

  it.each([
    ["a technical failure", failed("error"), "Analisisnya gagal", /kendala teknis, bukan penilaian/],
    ["running out of time", failed("timeout"), "Waktunya habis", /terlalu lama, jadi dihentikan/],
    ["being cancelled", jobAfter(jobEvents("data", "eligibility", { type: "cancelled" })), "Permintaan dibatalkan", /Tidak ada hasil yang disimpan/],
  ])("tells %s apart", async (_name, job, title, text) => {
    const { container } = await open(job);
    expect(await heading(title)).toBeVisible();
    expect(announced()).toMatch(text);
    expect(stages()).toEqual(["Selesai", "Berhenti di sini", ...Array(4).fill("Tidak dijalankan")]);
    expect(FakeEventSource.opened).toHaveLength(0);
    await expectNoAxeViolations(container);
  });

  it("says what is missing when there is not enough data", async () => {
    const summary = "Datanya belum cukup untuk memberi rekomendasi. Lengkapi data instrumennya, lalu minta lagi.";
    const reasons = [{ code: "unjudged", text: "Belum bisa dinilai karena datanya kurang: Dana Saham Baru.", factIds: [] }];
    await open(jobAfter(finished), [makeRecommendation({ action: "INSUFFICIENT_DATA", summary, reasons })]);
    expect(await heading("Datanya belum cukup")).toBeVisible();
    await expectAnnounced(summary);
    expect(within(screen.getByRole("list", { name: "Yang kurang" })).getByText(/Dana Saham Baru/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Lengkapi data instrumen" })).toHaveAttribute("href", "/explore");
    expect(screen.queryByRole("button", { name: "Coba lagi" })).toBeNull();
  });

  it("offers to load the result again", async () => {
    const { user, state } = await open(jobAfter(finished), []);
    const again = await screen.findByRole("button", { name: "Muat hasilnya lagi" });
    state.recommendations = [makeRecommendation()];
    await user.click(again);
    await waitFor(() => expect(announced()).toMatch(/^Tidak perlu membeli/));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("knows a request that does not exist", async () => {
    server.use(...recommendationHandlers().handlers);
    renderPage(<RequestStatus id={jobAfter([]).id} />);
    expect(await heading("Permintaan tidak ditemukan")).toBeVisible();
  });
});

describe("cancelling and trying again", () => {
  it("cancels, says so, and keeps the focus on the page", async () => {
    const { user, stream } = await open(jobAfter(jobEvents("data")));
    await user.click(screen.getByRole("button", { name: "Batalkan" }));
    expect(await heading("Permintaan dibatalkan")).toHaveFocus();
    expect(stages()[0]).toBe("Berhenti di sini");
    expect(stream!.readyState).toBe(FakeEventSource.CLOSED);
    expect(record.sent.map(({ path }) => path)).toEqual([`/api/v1/recommendation-jobs/${jobAfter([]).id}/cancel`]);
  });

  it("shows the outcome when it was over before it could be cancelled", async () => {
    const { user, state } = await open(jobAfter(jobEvents("data")));
    state.jobs = [jobAfter(finished)];
    await user.click(screen.getByRole("button", { name: "Batalkan" }));
    expect(await heading("Analisisnya selesai")).toBeVisible();
  });

  it("asks the same again as a new request", async () => {
    const { user, state } = await open(jobAfter(jobEvents({ type: "failed", reason: "error" })));
    await user.dblClick(screen.getByRole("button", { name: "Coba lagi" }));
    await waitFor(() => expect(state.jobs).toHaveLength(2));
    await waitFor(() => expect(window.location.pathname).toBe(`/recommendations/requests/${state.jobs[1]!.id}`));
    expect(state.jobs).toHaveLength(2);
  });

  it("asks once when the answer got lost and the user tries again", async () => {
    const { user, state } = await open(jobAfter(jobEvents({ type: "failed", reason: "error" })));
    server.use(http.post("*/v1/recommendation-jobs/:id/retry", () => HttpResponse.error(), { once: true }));
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByRole("alert")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));
    await waitFor(() => expect(state.jobs).toHaveLength(2));
    expect(record.sent).toHaveLength(2);
    expect(record.sent[1]!.key).toBe(record.sent[0]!.key);
  });

  it("explains why it cannot be asked again", async () => {
    const { user } = await open(jobAfter(jobEvents({ type: "cancelled" })));
    server.use(http.post("*/v1/recommendation-jobs/:id/retry", ({ request }) => problem(request, 409, PROBLEM_CODES.profileIncomplete, "Incomplete.")));
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Lengkapi atau perbarui dulu profilmu.*Buat permintaan baru untuk melihat apa yang perlu diubah/);
    expect(screen.getByRole("link", { name: "Buat permintaan baru" })).toHaveAttribute("href", "/recommendations/new");
  });
});

describe("in the background", () => {
  it("shows the outcome when it was reached in a tab that was not on screen", async () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const { stream, state } = await open(jobAfter(jobEvents("data")));
    stream!.refuse();
    state.jobs = [jobAfter(finished)];
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Analisisnya selesai"), { timeout: 4_000 });
  });

  it("follows it from another page and says when it is over", async () => {
    const { user, stream } = await open(jobAfter(jobEvents("data")));
    expect(screen.getByRole("link", { name: "Lanjutkan di latar belakang" })).toHaveAttribute("href", "/dashboard");
    window.history.replaceState(null, "", "/dashboard");
    show(null);
    expect(stream!.readyState).toBe(FakeEventSource.CLOSED);
    await waitFor(() => expect(FakeEventSource.opened).toHaveLength(2));
    FakeEventSource.opened[1]!.send(...finished);
    expect(await screen.findByText("Analisis rekomendasimu selesai")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Lihat" }));
    expect(window.location.pathname).toBe(`/recommendations/${RECOMMENDATION_ID}`);
  });

  it("says when it failed there", async () => {
    await open(jobAfter(jobEvents("data")));
    show(null);
    await waitFor(() => expect(FakeEventSource.opened).toHaveLength(2));
    FakeEventSource.opened[1]!.send(...jobEvents("data", { type: "failed", reason: "error" }));
    expect(await screen.findByText("Analisis rekomendasimu gagal")).toBeVisible();
    window.history.replaceState(null, "", "/dashboard");
    await userEvent.click(screen.getByRole("button", { name: "Lihat" }));
    expect(window.location.pathname).toBe(`/recommendations/requests/${jobAfter([]).id}`);
  });

  it("shows the latest status when the page is opened again, and is followed once", async () => {
    const { state } = await open(jobAfter(jobEvents("data")));
    show(null);
    await waitFor(() => expect(FakeEventSource.opened).toHaveLength(2));
    FakeEventSource.opened[1]!.send(...jobEvents("data", "eligibility"));
    show(state.jobs[0]!.id);
    await expectAnnounced("Tahap 2 dari 6: Memeriksa kelayakan.");
    await waitFor(() => expect(FakeEventSource.opened.filter(({ readyState }) => readyState !== FakeEventSource.CLOSED)).toHaveLength(1));
  });

  it("stays quiet about a request that was over when the user left", async () => {
    await open(jobAfter(finished));
    show(null);
    await screen.findByRole("heading", { name: "Halaman lain" });
    expect(screen.queryByText(/Analisis rekomendasimu/)).toBeNull();
    expect(FakeEventSource.opened).toHaveLength(0);
  });
});

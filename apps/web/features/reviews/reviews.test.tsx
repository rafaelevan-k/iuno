import type { DecisionQuality, OutcomeReview } from "@iuno/contracts";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";
import { toast, Toaster } from "@/components/ui/toast";
import { formatDate } from "@/lib/format";
import { expectNoAxeViolations } from "@/test/axe";
import { shiftDate } from "@/test/dates";
import { invalid } from "@/test/problems";
import { makeRecommendation } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { dialog } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { completedReview, makeReview, REVIEWED_FUND, reviewHandlers } from "@/test/review-handlers";
import { server } from "@/test/server";
import ReviewPage from "./review-page";
import { ReviewsTab } from "./reviews-tab";

const requests = recordRequests();
afterEach(() => act(() => { toast.dismiss(); })); // They outlive the page.

const settled = () => waitFor(() => expect(document.querySelector("[aria-busy='true']")).toBeNull());

describe("the list of reviews", () => {
  async function open(reviews: OutcomeReview[] = [], quality?: Partial<DecisionQuality>) {
    const world = reviewHandlers(reviews, quality);
    server.use(...world.handlers);
    const view = renderPage(<ReviewsTab />);
    await settled();
    return { user: userEvent.setup(), ...world, ...view };
  }
  const list = (name: string) => within(screen.getByRole("list", { name })).getAllByRole("listitem");

  it("says how a review comes to be when there is none", async () => {
    const { container } = await open();
    expect(screen.getByRole("heading", { name: "Tidak ada tinjauan yang menunggu" })).toBeVisible();
    expect(screen.getByText("Ringkasannya muncul setelah kamu mengisi tinjauan pertama.")).toBeVisible();
    expect(screen.getByText("Tinjauan yang selesai kamu isi tersimpan di sini.")).toBeVisible();
    await expectNoAxeViolations(container);
  });

  it("shows what is due first, then what is still to come, and what is done apart from that", async () => {
    const reviews = [
      makeReview({ dueOn: shiftDate(9), source: { type: "decision", decisionId: crypto.randomUUID(), decidedOn: "2026-12-01" }, instrument: null, reasoning: null }),
      makeReview({ dueOn: shiftDate(-2) }),
      completedReview(),
      completedReview({ score: null, completedAt: "2026-12-20T03:00:00.000Z" }),
    ];
    const { container } = await open(reviews);
    const [due, later] = list("Tinjauan yang belum diisi");
    expect(due).toHaveTextContent(`Dari jurnal${REVIEWED_FUND.name}Dana kas cocok untuk dana darurat.Bisa diisi sejak ${formatDate(shiftDate(-2))}`);
    expect(within(due!).getByRole("link")).toHaveAttribute("href", `/behavior/reviews/${reviews[1]!.id}`);
    expect(later).toHaveTextContent(`Rekomendasi yang ditundaRekomendasi yang ditundaMulai ${formatDate(shiftDate(9))}`);
    const [scored, unscored] = list("Tinjauan yang sudah diisi");
    expect(scored).toHaveTextContent(/Proses sedang · 3 dari 4Diisi 24 Des 2026/);
    expect(unscored).not.toHaveTextContent("Proses");
    // The process is what is judged; how much it brought in is on the page of the review.
    expect(container).not.toHaveTextContent(/2,5%|0,4%/);
    await expectNoAxeViolations(container);
  });

  it("gives a score over all of them only when there are enough", async () => {
    const { unmount } = await open([completedReview()]);
    expect(screen.getByText("Nilai keseluruhan muncul setelah 3 tinjauan punya nilai. Sekarang ada 1.")).toBeVisible();
    unmount();
    const { container } = await open([completedReview(), completedReview(), completedReview()], {
      score: { met: 9, assessed: 10, percent: 90, level: "high" },
      checks: [{ check: "budget", met: 2, assessed: 3 }, { check: "risk", met: 0, assessed: 0 }],
      theses: { holds: 1, changed: 2, broken: 0 },
    });
    const quality = screen.getByRole("region", { name: "Kualitas proses" });
    expect(quality).toHaveTextContent(/Untung dan rugi tidak ikut dihitung\.Tinggi9 dari 10 pemeriksaan terpenuhiDari 3 tinjauan/);
    expect(quality).toHaveTextContent("Sesuai budget2 dari 3Sesuai batas risikoBelum dinilai");
    expect(quality).toHaveTextContent("Masih berlaku1Berubah sebagian2Tidak berlaku lagi0");
    await expectNoAxeViolations(container);
  });

  it("loads the next ones and moves on to the first of them", async () => {
    const { user } = await open(Array.from({ length: 22 }, (_unused, index) => makeReview({ dueOn: shiftDate(index), instrument: { ...REVIEWED_FUND, name: `Dana ${index + 1}` } })));
    expect(list("Tinjauan yang belum diisi")).toHaveLength(20);
    await user.click(screen.getByRole("button", { name: "Muat berikutnya" }));
    await waitFor(() => expect(list("Tinjauan yang belum diisi")).toHaveLength(22));
    await waitFor(() => expect(screen.getByRole("link", { name: "Dana 21" })).toHaveFocus());
    expect(screen.queryByRole("button", { name: "Muat berikutnya" })).toBeNull();
  });

  it("offers to try each part again", async () => {
    server.use(http.get("*/v1/outcome-reviews*", () => HttpResponse.error()), http.get("*/v1/outcome-reviews/summary", () => HttpResponse.error()));
    renderPage(<ReviewsTab />);
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(3));
    server.use(...reviewHandlers([makeReview()]).handlers);
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Coba lagi" })[0]!);
    await waitFor(() => expect(list("Tinjauan yang belum diisi")).toHaveLength(1));
    expect(screen.getAllByRole("alert")).toHaveLength(2);
  });
});

describe("one review", () => {
  async function open(review: OutcomeReview) {
    const world = reviewHandlers([review]);
    server.use(...world.handlers);
    const view = renderPage(<><ReviewPage id={review.id} /><Toaster /></>);
    await settled();
    return { user: userEvent.setup(), ...world, ...view };
  }
  const section = (name: string) => screen.getByRole("region", { name });
  const answer = async (user: UserEvent, thesis: RegExp, triggers: string) => {
    await user.click(screen.getByRole("radio", { name: thesis }));
    await user.click(screen.getByRole("radio", { name: triggers }));
  };
  const save = (user: UserEvent) => user.click(screen.getByRole("button", { name: "Simpan tinjauan" }));
  const lesson = () => screen.getByLabelText<HTMLTextAreaElement>(/^Pelajaran/);
  const answered = () => waitFor(() => expect(screen.getByRole("region", { name: "Jawabanmu" })).toBeVisible());

  it("keeps how it was decided apart from what came of it", async () => {
    const review = makeReview({ dueOn: shiftDate(-1), recommendation: { id: makeRecommendation().id, action: "CONSIDER_BUY", summary: "Pertimbangkan membeli.", createdAt: "2026-11-20T03:00:00.000Z" } });
    const { container } = await open(review);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(`Tinjau keputusan: ${REVIEWED_FUND.name}`);
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(["Alasanmu waktu itu", "Cara memutuskannya", "Isi tinjauan", "Hasilnya sejauh ini"]);
    expect(section("Alasanmu waktu itu")).toHaveTextContent("Ditulis 24 Nov 2026.Dana kas cocok untuk dana darurat.");
    expect(within(section("Alasanmu waktu itu")).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      `/behavior?entry=${(review.source as { journalEntryId: string }).journalEntryId}`, `/recommendations/${makeRecommendation().id}`, `/explore/${REVIEWED_FUND.id}`,
    ]);
    const process = section("Cara memutuskannya");
    expect(within(process).getAllByRole("listitem").map((item) => within(item).getByText(/^(Terpenuhi|Belum terpenuhi|Tidak berlaku|Belum bisa dinilai)$/).textContent)).toEqual(["Terpenuhi", "Terpenuhi", "Belum terpenuhi", "Tidak berlaku", "Belum bisa dinilai"]);
    expect(process).not.toHaveTextContent("%");
    const outcome = section("Hasilnya sejauh ini");
    expect(outcome).toHaveTextContent(/Untung tidak membuktikan keputusannya baik.*Beli Test Money Market Fund20 Nov 2026 sampai 23 Des 2026Periode pendek/);
    expect(outcome).toHaveTextContent(/Perubahan harga.2,5%Indeks pasar uang \(pembanding\)\+0,4%/);
    // Neither red nor green.
    expect(outcome.querySelector("[class*=negative], [class*=positive]")).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("asks both questions, and starts without an answer", async () => {
    const { user, container } = await open(makeReview());
    for (const radio of screen.getAllByRole("radio")) expect(radio).not.toBeChecked();
    await save(user);
    expect(screen.getAllByText("Pilih salah satu dulu.")).toHaveLength(2);
    expect(screen.getByRole("radio", { name: /^Masih berlaku/ })).toHaveFocus();
    expect(screen.getByRole("radiogroup", { name: "Apakah alasanmu waktu itu masih berlaku?" })).toBeInvalid();
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole("radio", { name: /^Masih berlaku/ }));
    await save(user);
    expect(screen.getByRole("radio", { name: "Sudah" })).toHaveFocus();
    expect(screen.getAllByText("Pilih salah satu dulu.")).toHaveLength(1);
    expect(requests.sent).toHaveLength(0);
  });

  it("is completed with only the answers that are needed", async () => {
    const { user, container } = await open(makeReview());
    await answer(user, /^Tidak berlaku lagi/, "Belum");
    await save(user);
    await answered();
    expect(requests.sent).toMatchObject([{ method: "PUT", ifMatch: '"1"', body: { thesisStatus: "broken", triggersChecked: false, lesson: null, nextReviewOn: null } }]);
    expect(section("Jawabanmu")).toHaveTextContent("AlasanmuTidak berlaku lagiHal yang bisa membatalkannyaBelum diperiksa");
    expect(section("Jawabanmu")).not.toHaveTextContent("Pelajaran");
    expect(section("Cara memutuskannya")).toHaveTextContent("Sedang2 dari 4 pemeriksaan terpenuhi");
    expect(await screen.findByText("Tinjauan tersimpan")).toBeVisible();
    await waitFor(() => expect(document.activeElement).toHaveAttribute("id", "review-answers"));
    expect(screen.queryByRole("button", { name: "Tunda" })).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("keeps a lesson, and plans the next look", async () => {
    const { user, state } = await open(makeReview());
    await answer(user, /^Berubah sebagian/, "Sudah");
    await user.type(lesson(), "ab");
    fireEvent.change(screen.getByLabelText(/^Tinjau lagi pada/), { target: { value: shiftDate(0) } });
    await save(user);
    expect(lesson()).toHaveFocus();
    expect(lesson()).toHaveAccessibleDescription(/minimal 3 huruf.*Dienkripsi/);
    expect(screen.getByLabelText(/^Tinjau lagi pada/)).toHaveAccessibleDescription(/Pilih tanggal setelah hari ini/);
    await user.type(lesson(), "c lebih awal");
    fireEvent.change(screen.getByLabelText(/^Tinjau lagi pada/), { target: { value: shiftDate(30) } });
    await save(user);
    await answered();
    expect(section("Jawabanmu")).toHaveTextContent("Pelajaranabc lebih awal");
    expect(state.reviews.map(({ status, dueOn }) => [status, dueOn])).toEqual([["completed", shiftDate(0)], ["open", shiftDate(30)]]);
  });

  it("can be answered again, without planning anything", async () => {
    const { user, state } = await open(completedReview());
    await user.click(screen.getByRole("button", { name: "Ubah jawaban" }));
    await waitFor(() => expect(screen.getByRole("radio", { name: /^Masih berlaku/ })).toHaveFocus());
    expect(screen.getByRole("radio", { name: /^Berubah sebagian/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Sudah" })).toBeChecked();
    expect(lesson()).toHaveValue("Catat alasannya di hari yang sama.");
    expect(screen.queryByLabelText(/^Tinjau lagi pada/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Batal" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Ubah jawaban" })).toHaveFocus());
    await user.click(screen.getByRole("button", { name: "Ubah jawaban" }));
    await user.clear(lesson());
    await save(user);
    await answered();
    expect(state.reviews[0]).toMatchObject({ version: 3, answers: { thesisStatus: "changed", triggersChecked: true, lesson: null, hasLesson: false } });
  });

  it("keeps what was typed when it was answered from somewhere else", async () => {
    const review = makeReview();
    const { user, change, state } = await open(review);
    await answer(user, /^Masih berlaku/, "Sudah");
    await user.type(lesson(), "Punyaku");
    change(completedReview({ ...review, version: 2, status: "completed", isDue: false, completedAt: "2026-12-24T05:00:00.000Z", answers: { thesisStatus: "broken", triggersChecked: false, lesson: "Dari ponsel.", hasLesson: true } }));
    await save(user);
    expect(await screen.findByRole("alert")).toHaveTextContent("Tinjauan ini baru saja diubah dari tempat lain. Isianmu masih ada; simpan lagi untuk menggantinya.");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Tunda" })).toBeNull());
    expect(lesson()).toHaveValue("Punyaku");
    await save(user);
    await answered();
    expect(state.reviews[0]).toMatchObject({ version: 3, answers: { thesisStatus: "holds", lesson: "Punyaku" } });
  });

  it("puts what the API rejects next to its field, and sends a lost answer under the same key", async () => {
    const { user } = await open(makeReview());
    await answer(user, /^Masih berlaku/, "Sudah");
    fireEvent.change(screen.getByLabelText(/^Tinjau lagi pada/), { target: { value: shiftDate(5) } });
    server.use(http.put("*/v1/outcome-reviews/:id/completion", ({ request }) => invalid(request, [{ path: ["body", "nextReviewOn"], code: "custom", message: "Terlalu jauh." }]), { once: true }));
    await save(user);
    await waitFor(() => expect(screen.getByLabelText(/^Tinjau lagi pada/)).toHaveFocus());
    expect(screen.getByLabelText(/^Tinjau lagi pada/)).toHaveAccessibleDescription(/Terlalu jauh/);
    expect(screen.queryByRole("alert")).toBeNull();
    server.use(http.put("*/v1/outcome-reviews/:id/completion", () => HttpResponse.error(), { once: true }));
    await save(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(/belum dapat dijangkau/);
    await save(user);
    await answered();
    expect(new Set(requests.sent.map(({ key }) => key)).size).toBe(1);
  });

  it("can be put off to a later day", async () => {
    const { user, state } = await open(makeReview());
    await user.click(screen.getByRole("button", { name: "Tunda" }));
    expect(dialog().getByText(/Tanggal tinjau di jurnalnya ikut pindah/)).toBeVisible();
    await expectNoAxeViolations(document.body);
    for (const early of ["", shiftDate(0)]) {
      fireEvent.change(dialog().getByLabelText("Tinjau pada"), { target: { value: early } });
      await user.click(dialog().getByRole("button", { name: "Tunda" }));
      expect(dialog().getByLabelText("Tinjau pada")).toHaveAccessibleDescription("Pilih tanggal setelah hari ini.");
      expect(dialog().getByLabelText("Tinjau pada")).toHaveFocus();
    }
    expect(requests.sent).toHaveLength(0);
    fireEvent.change(dialog().getByLabelText("Tinjau pada"), { target: { value: shiftDate(14) } });
    await user.click(dialog().getByRole("button", { name: "Tunda" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("button", { name: "Tunda" })).toHaveFocus();
    expect(state.reviews[0]).toMatchObject({ dueOn: shiftDate(14), version: 2, status: "open" });
    expect(await screen.findByText(`Dijadwalkan ${formatDate(shiftDate(14))}`)).toBeVisible();
    // It may be answered before that day all the same.
    expect(screen.getByRole("button", { name: "Simpan tinjauan" })).toBeEnabled();
  });

  it("says why it cannot be put off", async () => {
    const review = makeReview({ source: { type: "decision", decisionId: crypto.randomUUID(), decidedOn: "2026-12-01" } });
    const { user, change } = await open(review);
    await user.click(screen.getByRole("button", { name: "Tunda" }));
    expect(dialog().queryByText(/jurnal/)).toBeNull();
    fireEvent.change(dialog().getByLabelText("Tinjau pada"), { target: { value: shiftDate(14) } });
    change({ ...review, version: 2, dueOn: shiftDate(3), isDue: false });
    await user.click(dialog().getByRole("button", { name: "Tunda" }));
    expect(await dialog().findByRole("alert")).toHaveTextContent(/baru saja diubah dari tempat lain/);
    await user.click(dialog().getByRole("button", { name: "Tunda" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(requests.sent.map(({ ifMatch }) => ifMatch)).toEqual(['"1"', '"2"']);
  });

  it("does not let an unreadable lesson be overwritten", async () => {
    await open(completedReview({ reasoning: null, answers: { thesisStatus: "holds", triggersChecked: true, lesson: null, hasLesson: true } }));
    expect(section("Alasanmu waktu itu")).toHaveTextContent("kunci jurnal tidak ada di server");
    expect(section("Jawabanmu")).toHaveTextContent("Pelajaranmu belum bisa dibuka");
    expect(screen.queryByRole("button", { name: "Ubah jawaban" })).toBeNull();
  });

  it("says when there is nothing to measure yet", async () => {
    const [outcome] = makeReview().outcomes;
    const { unmount } = await open(makeReview({ outcomes: [] }));
    expect(section("Hasilnya sejauh ini")).toHaveTextContent("Tidak ada jual beli yang tertaut");
    unmount();
    const { container } = await open(makeReview({ outcomes: [{ ...outcome!, side: "sell", to: null, returnPercent: null, benchmark: { name: "Indeks", returnPercent: null } }] }));
    expect(section("Hasilnya sejauh ini")).toHaveTextContent(/Jual Test Money Market FundSejak 20 Nov 2026Hasil penjualan—Tidak tersediaIndeks \(pembanding\)—Tidak tersedia/);
    expect(section("Hasilnya sejauh ini")).not.toHaveTextContent("Periode pendek");
    await expectNoAxeViolations(container);
  });

  it("may be gone, or fail to load", async () => {
    server.use(...reviewHandlers().handlers);
    const { unmount } = renderPage(<ReviewPage id={crypto.randomUUID()} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Tinjauan tidak ditemukan" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Lihat semua tinjauan" })).toHaveAttribute("href", "/behavior?tab=reviews");
    unmount();
    const review = makeReview();
    server.use(http.get("*/v1/outcome-reviews/:id", () => HttpResponse.error()));
    renderPage(<ReviewPage id={review.id} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Tinjauan belum dapat dimuat" })).toBeVisible();
    server.use(...reviewHandlers([review]).handlers);
    await userEvent.setup().click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByRole("heading", { level: 1, name: /^Tinjau keputusan/ })).toBeVisible();
  });
});

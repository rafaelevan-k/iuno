import { MAX_MESSAGES_PER_THREAD, PROBLEM_CODES, type AssistantFailure, type AssistantMessage, type AssistantThread } from "@iuno/contracts";
import { LEGAL_DOCUMENT_VERSIONS } from "@iuno/domain/profile";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";
import { toast, Toaster } from "@/components/ui/toast";
import { assistantHandlers, failedMessage, makeAnswer, makeMessage, makeSent, makeThread, messageEvents, openMessage } from "@/test/assistant-handlers";
import { expectNoAxeViolations } from "@/test/axe";
import { FakeEventSource, installFakeEventSource } from "@/test/event-source";
import { catalogInstrument, moneyMarketFund } from "@/test/fixtures";
import { problem } from "@/test/problems";
import { makeSettings } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import Assistant from "./assistant";

installFakeEventSource();
const record = recordRequests();
afterEach(() => { act(() => { toast.dismiss(); }); });

type Options = NonNullable<Parameters<typeof assistantHandlers>[0]>;
const NO_AI = ["privacy_notice", "disclaimer"] as const;
const page = (privacyVersion: string = LEGAL_DOCUMENT_VERSIONS.privacy_notice) => <><Assistant privacyNotice={{ version: privacyVersion, content: <p>Teks privasi untuk test.</p> }} /><Toaster /></>;

/** Opens the page once its data is there. */
async function open(options: Options = {}, { address = "/assistant", privacyVersion }: { address?: string; privacyVersion?: string } = {}) {
  const api = assistantHandlers(options);
  server.use(...api.handlers);
  window.history.replaceState(null, "", address);
  const view = renderPage(page(privacyVersion));
  await screen.findByRole("checkbox", { name: "Portofolio" });
  await screen.findByRole("heading", { name: "Budget AI bulan ini" });
  return { user: userEvent.setup(), ...api, ...view };
}

/** Opens a conversation. Its newest question is the last article. */
async function openThread(messages: AssistantMessage[], options: Options = {}) {
  const thread = makeThread(messages);
  const view = await open({ threads: [thread], ...options }, { address: `/assistant?thread=${thread.id}` });
  await screen.findByRole("list", { name: "Percakapan" });
  return { ...view, thread, stream: FakeEventSource.opened.at(-1) };
}

const question = () => screen.getByRole("textbox", { name: "Pertanyaanmu" });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const kind = (name: string) => screen.getByRole("checkbox", { name });
const article = () => screen.getAllByRole("article").at(-1)!;
const status = () => within(article()).getAllByRole("status")[0]!.textContent;
const expectStatus = (text: string) => waitFor(() => expect(status()).toBe(text));
const part = (name: string) => within(article()).getByRole("region", { name });
const sentOf = (method: string, path: string | RegExp) => record.sent.filter((request) => request.method === method && (typeof path === "string" ? request.path.endsWith(path) : path.test(request.path)));

async function ask(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.type(question(), text);
  await user.click(button("Tanyakan"));
}

describe("asking", () => {
  it("starts without any answer, and only fills in a question that is suggested", async () => {
    const { user, container } = await open();
    expect(screen.queryByRole("article")).toBeNull();
    expect(screen.getByText("Belum ada. Pertanyaanmu tersimpan di sini, terenkripsi.")).toBeVisible();
    await expectNoAxeViolations(container);
    await user.click(button("Apakah dana daruratku sudah cukup?"));
    expect(question()).toHaveValue("Apakah dana daruratku sudah cukup?");
    expect(question()).toHaveFocus();
    expect(record.sent).toEqual([]);
  });

  it("sends the question with the data that is on, and follows it to its answer", async () => {
    const { user, state, change, container } = await open();
    await ask(user, "  Apakah dana daruratku cukup?  ");
    const heading = await screen.findByRole("heading", { level: 2, name: "Apakah dana daruratku cukup?" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(state.asked).toEqual([{ question: "Apakah dana daruratku cukup?", dataKinds: ["portfolio", "goals", "finances", "risk_profile"], instrumentId: null }]);
    const { id: threadId, messages: [message] } = state.threads[0]!;
    expect(window.location.search).toBe(`?thread=${threadId}`);
    expect(question()).toHaveValue("");
    expect(button("Tanyakan")).toBeDisabled();
    expect(button("Tanyakan")).toHaveAccessibleDescription("Tunggu jawabannya selesai, atau batalkan dulu.");
    expect(status()).toBe("Menunggu giliran…");

    const stream = FakeEventSource.opened.at(-1)!;
    expect(stream.url).toMatch(new RegExp(`/v1/assistant/messages/${message!.id}/events$`));
    const events = messageEvents("data", "answer", { type: "completed" });
    stream.send(events[0]!);
    await expectStatus("Mengumpulkan data yang kamu izinkan…");
    stream.send(events[1]!);
    await expectStatus("AI menyusun jawabannya, lalu Iuno memeriksanya…");
    await expectNoAxeViolations(container);

    const usageLoads = record.loaded.filter((path) => path.endsWith("/v1/ai/usage")).length;
    state.budget.used = "15200";
    change(message!.id, { status: "completed", completedAt: events[2]!.at, events, sent: makeSent(), answer: makeAnswer() });
    stream.send(events[2]!);
    expect(await within(article()).findByText("Dana daruratmu cukup untuk tiga bulan.")).toBeVisible();
    expect(status()).toMatch(/^Dijawab 24 Des 2026/);
    expect(stream.readyState).toBe(FakeEventSource.CLOSED);
    // It was paid for.
    await waitFor(() => expect(screen.getByText("Terpakai").parentElement).toHaveTextContent(/Rp\s15\.200/));
    expect(record.loaded.filter((path) => path.endsWith("/v1/ai/usage"))).toHaveLength(usageLoads + 1);
    expect(button("Tanyakan")).toBeEnabled();
    expect(await screen.findByRole("link", { name: /^Apakah dana daruratku cukup\? ?1 pertanyaan, hari ini$/ })).toHaveAttribute("aria-current", "page");
  });

  it("goes on in the same conversation, still about the same instrument", async () => {
    const { user, state } = await openThread([makeMessage({ instrument: { id: moneyMarketFund.id, name: moneyMarketFund.name } })]);
    expect(screen.getByText("Tentang").textContent).toBe(`Tentang ${moneyMarketFund.name}`);
    await ask(user, "Bagaimana biayanya?");
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(2));
    expect(question()).toHaveValue("");
    expect(state.asked[0]).toMatchObject({ question: "Bagaimana biayanya?", instrumentId: moneyMarketFund.id });
    expect(sentOf("POST", /\/threads\/[^/]+\/messages$/)).toHaveLength(1);
  });

  it("refuses a question without words, and says so at the field", async () => {
    const { user } = await open();
    await user.type(question(), "a ");
    await user.click(button("Tanyakan"));
    expect(question()).toHaveAccessibleDescription(/Tulis pertanyaannya dulu, paling sedikit 3 huruf\./);
    expect(question()).toBeInvalid();
    expect(question()).toHaveFocus();
    expect(record.sent).toEqual([]);
  });

  it("asks once when the answer to the request got lost, and keeps what was typed", async () => {
    const { user, state } = await open();
    server.use(http.post("*/v1/assistant/threads", () => HttpResponse.error(), { once: true }));
    await ask(user, "Apa itu NAB?");
    expect(await screen.findByRole("alert")).toHaveTextContent("Iuno belum bisa dihubungi.");
    expect(question()).toHaveValue("Apa itu NAB?");
    await user.click(button("Tanyakan"));
    await screen.findByRole("article");
    const [first, second] = sentOf("POST", "/v1/assistant/threads");
    expect(second!.key).toBe(first!.key);
    expect(state.asked).toHaveLength(1);
  });

  it("says why the API refuses, in its words, and shows what was asked meanwhile", async () => {
    const { user, state, thread } = await openThread([makeMessage()]);
    state.threads = [makeThread([...thread.messages, openMessage([], { id: crypto.randomUUID(), question: "Ditanyakan dari HP" })])];
    await ask(user, "Pertanyaan kedua");
    expect(await screen.findByText("Pertanyaan sebelumnya masih dijawab. Tunggu dulu atau batalkan.")).toBeVisible();
    expect(await screen.findByRole("heading", { name: "Ditanyakan dari HP" })).toBeVisible();
    expect(question()).toHaveValue("Pertanyaan kedua");
  });

  it("sends with Ctrl+Enter", async () => {
    const { user, state } = await open();
    await user.type(question(), "Apa itu NAB?{Control>}{Enter}{/Control}");
    await screen.findByRole("article");
    expect(state.asked).toHaveLength(1);
  });

  it("stops at the most questions that a conversation can hold", async () => {
    const { user } = await openThread(Array.from({ length: MAX_MESSAGES_PER_THREAD }, () => makeMessage({ id: crypto.randomUUID() })));
    expect(screen.getByText(/^Percakapan ini sudah berisi 50 pertanyaan\./)).toBeVisible();
    expect(screen.queryByRole("textbox", { name: "Pertanyaanmu" })).toBeNull();
    await user.click(button("Percakapan baru"));
    await waitFor(() => expect(question()).toHaveFocus());
    expect(window.location.search).toBe("");
    expect(screen.queryByRole("article")).toBeNull();
  });
});

describe("a question about one instrument", () => {
  const address = `/assistant?instrument=${moneyMarketFund.id}`;
  const withInstrument = async (options?: Options) => {
    server.use(http.get("*/v1/instruments/:id", ({ request, params }) => params.id === moneyMarketFund.id ? HttpResponse.json(catalogInstrument(moneyMarketFund)) : problem(request, 404, PROBLEM_CODES.resourceNotFound, "Tidak ada.")));
    return open(options, { address });
  };

  it("names it, suggests questions about it, and sends which one it is", async () => {
    const { user, state } = await withInstrument();
    await user.click(await screen.findByRole("button", { name: `Apakah ${moneyMarketFund.name} masih cocok untuk tujuanku?` }));
    await user.click(button("Tanyakan"));
    await screen.findByRole("article");
    expect(state.asked[0]!.instrumentId).toBe(moneyMarketFund.id);
    expect(window.location.search).toBe(`?thread=${state.threads[0]!.id}`);
  });

  it("can be about something else after all", async () => {
    const { user, state } = await withInstrument();
    await user.click(await screen.findByRole("button", { name: "Tanya hal lain" }));
    expect(question()).toHaveFocus();
    expect(screen.queryByText("Tentang")).toBeNull();
    await ask(user, "Apa itu NAB?");
    await screen.findByRole("article");
    expect(state.asked[0]!.instrumentId).toBeNull();
  });

  it("says when the instrument is not there, and takes a question all the same", async () => {
    server.use(http.get("*/v1/instruments/:id", ({ request }) => problem(request, 404, PROBLEM_CODES.resourceNotFound, "Tidak ada.")));
    await open({}, { address });
    expect(await screen.findByRole("alert")).toHaveTextContent("Instrumen yang ingin kamu tanyakan belum dapat dimuat");
    expect(button("Tanyakan")).toBeEnabled();
  });

  it("ignores an address that it cannot read", async () => {
    await open({}, { address: "/assistant?thread=1&instrument=x" });
    expect(button("Apa itu durasi obligasi?")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("link", { name: "Simulasi skenario" })).toHaveAttribute("href", "/portfolio/scenarios");
  });
});

describe("an answer", () => {
  it("keeps facts, conclusions, assumptions, and what is missing apart", async () => {
    const { container } = await openThread([makeMessage({
      answer: makeAnswer({
        assumptions: [{ text: "Pengeluaranmu tetap sama.", refs: [] }],
        missing: [{ code: "nothing_recorded", dataKind: "goals", text: "Belum ada tujuan." }, { code: "nothing_to_compare", dataKind: null, text: "Tidak ada pembanding." }],
        watchFor: [{ text: "Tujuannya berubah.", refs: [] }], reviewOn: "2027-03-24",
      }),
    })]);
    expect(within(part("Fakta dari datamu")).getByText("Dana daruratmu Rp6.000.000.")).toBeVisible();
    expect(part("Kesimpulan AI")).toHaveTextContent("Bisa keliru, walaupun faktanya benar.");
    expect(part("Kesimpulan AI")).toHaveTextContent("Porsi terbesarmu ada di satu produk.");
    expect(part("Kesimpulan AI")).not.toHaveTextContent("Dana daruratmu Rp6.000.000.");
    expect(part("Asumsi yang dipakai")).toHaveTextContent("Pengeluaranmu tetap sama.");
    expect(part("Yang membuat alasannya tidak berlaku lagi")).toHaveTextContent("Tujuannya berubah.");
    expect(within(part("Data yang kurang")).getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([["Buat tujuan", "/goals"]]);
    expect(within(article()).getByText("Tinjau lagi paling lambat 24 Mar 2027.")).toBeVisible();
    expect(within(article()).getByText(/^Kalimatnya ditulis AI dari Contoh AI \(contoh-1\)/)).toBeVisible();
    await expectNoAxeViolations(container);
  });

  it("opens to the evidence of each statement, with its date and source", async () => {
    const sent = makeSent({ journal: [{ ref: "j1", id: crypto.randomUUID(), writtenAt: "2026-12-20T03:00:00.000Z" }], terms: [{ ref: "t1", term: "NAB", meaning: "Harga satu unit." }] });
    const { user } = await openThread([makeMessage({ sent, answer: makeAnswer({ inferences: [{ text: "Alasannya masih berlaku.", refs: ["f2", "j1", "t1"] }, { text: "Tanpa bukti.", refs: [] }] }) })]);
    const conclusions = part("Kesimpulan AI");
    const [withEvidence, without] = within(conclusions).getAllByRole("listitem").filter((item) => item.parentElement!.parentElement === conclusions);
    expect(within(without!).queryByText(/data di baliknya/)).toBeNull();
    const evidence = within(withEvidence!).getByText("Porsi").closest("ul")!;
    expect(evidence).not.toBeVisible();
    await user.click(within(withEvidence!).getByText("Lihat 3 data di baliknya"));
    expect(evidence).toBeVisible();
    expect(evidence).toHaveTextContent(/Porsi, Reksa Dana Contoh40%Harga dari Harga manual, 24 Des 2026/);
    expect(evidence).toHaveTextContent(/Entri jurnal dari 20 Des 2026/);
    expect(evidence).toHaveTextContent("NABHarga satu unit.");
    expect(evidence).not.toHaveTextContent("Dana darurat");
  });

  it("shows everything that was sent, and to whom", async () => {
    const { user } = await openThread([makeMessage({ sent: makeSent({ providers: [{ id: "contoh-ai", name: "Contoh AI" }, { id: "cadangan", name: "AI Cadangan" }], earlierMessages: 2 }) })]);
    await user.click(within(article()).getByText("Lihat semua yang dikirim ke Contoh AI dan AI Cadangan"));
    expect(within(article()).getByText("Pertanyaanmu, persis seperti yang kamu tulis.")).toBeVisible();
    expect(within(article()).getByText("2 pertanyaan sebelumnya di percakapan ini, dengan ringkasan jawabannya.")).toBeVisible();
    expect(within(article()).getByText("2 data dari portofolio, kondisi keuangan.")).toBeVisible();
    expect(part("Data: Umum")).toHaveTextContent("Dana daruratRp6.000.000");
    expect(part("Data: Reksa Dana Contoh")).toHaveTextContent("Porsi40%");
  });

  it("leads from a question about a scenario to the simulation", async () => {
    await openThread([makeMessage({ answer: makeAnswer({ topic: "scenario" }) }), makeMessage({ id: crypto.randomUUID(), answer: makeAnswer() })]);
    const [scenario, other] = screen.getAllByRole("article");
    expect(within(scenario!).getByRole("link", { name: "Coba skenario lain" })).toHaveAttribute("href", "/portfolio/scenarios");
    expect(within(other!).queryByRole("link", { name: "Coba skenario lain" })).toBeNull();
  });

  it("fills in a question that could come next, without sending it", async () => {
    const { user } = await openThread([makeMessage({ answer: makeAnswer({ followUps: ["Berapa bulan lagi targetnya tercapai?"] }) })]);
    await user.click(within(part("Pertanyaan lanjutan")).getByRole("button"));
    expect(question()).toHaveValue("Berapa bulan lagi targetnya tercapai?");
    expect(question()).toHaveFocus();
    expect(record.sent).toEqual([]);
  });

  it("only offers what comes next at the newest answer", async () => {
    await openThread([makeMessage({ answer: makeAnswer({ followUps: ["Yang lama?"] }) }), makeMessage({ id: crypto.randomUUID(), answer: makeAnswer({ followUps: ["Yang baru?"] }) })]);
    expect(button("Yang baru?")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Yang lama?" })).toBeNull();
  });

  it("leads a request for a recommendation to where those are made, with what was named", async () => {
    await openThread([makeMessage({ sent: null, answer: { outcome: "recommendation", amount: "500000", instrument: { id: moneyMarketFund.id, name: moneyMarketFund.name } } })]);
    const target = new URL(within(article()).getByRole("link", { name: "Minta rekomendasi" }).getAttribute("href")!, "http://localhost");
    expect(target.pathname).toBe("/recommendations/new");
    expect(target.search).toContain("500000");
    expect(target.search).toContain(moneyMarketFund.id);
    expect(article()).toHaveTextContent(/Rp\s500\.000 dan Test Money Market Fund dari pertanyaanmu sudah diisikan\./);
  });

  it("says what it is for when a question is about something else", async () => {
    await openThread([makeMessage({ answer: { outcome: "out_of_scope" } })]);
    expect(article()).toHaveTextContent("Pertanyaan ini di luar itu.");
  });
});

describe("not enough data", () => {
  const lacking = (id: string = crypto.randomUUID()) => makeMessage({
    id, sent: null, dataKinds: ["portfolio"],
    answer: { outcome: "insufficient_data", missing: [{ code: "not_shared", dataKind: "finances", text: "Kondisi keuangan sedang dimatikan." }, { code: "cash_incomplete", dataKind: "portfolio", text: "Ada setoran yang belum dicatat." }, { code: "price", dataKind: "portfolio", text: "Harganya sudah lama." }] },
  });

  it("says what is missing with where to add it, and asks again with it", async () => {
    const { user, state, container } = await openThread([lacking()]);
    expect(article()).toHaveTextContent("Tidak ada yang dikirim ke AI, jadi tidak ada biaya.");
    expect(within(part("Data yang kurang")).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/portfolio", "/explore"]);
    await user.click(kind("Kondisi keuangan"));
    await user.click(button("Pakai kondisi keuangan"));
    expect(kind("Kondisi keuangan")).toBeChecked();
    expect(within(part("Data yang kurang")).getByText("Ikut dipakai di pertanyaan berikutnya")).toBeVisible();
    await expectNoAxeViolations(container);
    await user.click(button("Tanyakan lagi"));
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(2));
    expect(state.asked[0]).toMatchObject({ question: "Apakah dana daruratku cukup?" });
    expect(state.asked[0]!.dataKinds).toContain("finances");
  });
});

describe("when no answer comes", () => {
  it.each<[AssistantFailure, string]>([
    ["provider_failed", "layanan AI sedang terganggu. Coba lagi beberapa menit lagi."],
    ["budget_used_up", "sisa budget AI bulan ini tidak cukup. Budget dihitung ulang mulai tanggal 1 bulan depan."],
    ["account_problem", "akun layanan AI di server perlu diperiksa."],
    ["answer_rejected", "jawaban AI tidak lolos pemeriksaan Iuno. Tanyakan dengan kata lain"],
    ["no_consent", "kamu belum mengizinkan pemrosesan oleh AI. Beri izin dulu"],
    ["timeout", "waktunya habis."],
    ["error", "Iuno mengalami kendala teknis."],
  ])("explains %s with what to do", async (reason, text) => {
    await openThread([failedMessage(reason)]);
    expect(status()).toBe("Tidak ada jawaban");
    expect(article()).toHaveTextContent(`Pertanyaan ini belum terjawab, karena ${text}`);
    expect(button("Tanyakan lagi")).toBeEnabled();
  });

  it("asks the same question again, with the data that is on now", async () => {
    const { user, state } = await openThread([failedMessage("provider_failed", { sent: makeSent() })]);
    // What went out shows also without an answer.
    expect(within(article()).getByText("Lihat semua yang dikirim ke Contoh AI")).toBeVisible();
    await user.click(kind("Portofolio"));
    await user.click(button("Tanyakan lagi"));
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(2));
    expect(state.asked).toEqual([{ question: "Apakah dana daruratku cukup?", dataKinds: ["goals", "finances", "risk_profile"], instrumentId: null }]);
    expect(screen.getAllByRole("button", { name: /Tanyakan|Batalkan/ }).map((item) => item.textContent)).toEqual(["Batalkan", "Tanyakan"]);
  });

  it("tells that it tries again, and why", async () => {
    const { stream } = await openThread([openMessage()]);
    stream!.send(...messageEvents("data", "answer", { type: "retrying", reason: "timeout" }));
    await expectStatus("Menunggu giliran… Percobaan ke-2, karena yang sebelumnya terlalu lama.");
    stream!.send(messageEvents("data", "answer", { type: "retrying", reason: "timeout" }, "data").at(-1)!);
    await expectStatus("Mengumpulkan data yang kamu izinkan… Percobaan ke-2, karena yang sebelumnya terlalu lama.");
  });

  it("asks for the state itself when events do not arrive", async () => {
    const { change, thread, stream } = await openThread([openMessage()]);
    stream!.refuse();
    change(thread.messages[0]!.id, { ...makeMessage() });
    expect(await within(article()).findByText("Dana daruratmu cukup untuk tiga bulan.", {}, { timeout: 4_000 })).toBeVisible();
  });
});

describe("cancelling", () => {
  it("stops a question that is running, and lets it be asked again", async () => {
    const { user, state, stream, container } = await openThread([openMessage(messageEvents("data"))]);
    expect(status()).toBe("Mengumpulkan data yang kamu izinkan…");
    await user.click(button("Batalkan"));
    await waitFor(() => expect(status()).toBe("Kamu membatalkan pertanyaan ini"));
    expect(article()).toHaveTextContent("Belum ada yang dikirim ke AI.");
    expect(stream!.readyState).toBe(FakeEventSource.CLOSED);
    expect(sentOf("POST", /\/messages\/[^/]+\/cancel$/)).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Batalkan" })).toBeNull();
    // The button that had the focus is gone.
    expect(screen.getByRole("heading", { name: "Apakah dana daruratku cukup?" })).toHaveFocus();
    await expectNoAxeViolations(container);
    await user.click(button("Tanyakan lagi"));
    await waitFor(() => expect(state.asked).toHaveLength(1));
  });

  it("says that what was sent already is paid for", async () => {
    await openThread([openMessage([], { status: "cancelled", sent: makeSent(), completedAt: "2026-12-24T03:00:05.000Z" })]);
    expect(article()).toHaveTextContent("Permintaan yang sudah terkirim ke AI tetap mengurangi budgetmu.");
  });

  it("shows the answer when that was there first", async () => {
    const { user, change, thread } = await openThread([openMessage(messageEvents("data", "answer"))]);
    change(thread.messages[0]!.id, { ...makeMessage() });
    await user.click(button("Batalkan"));
    expect(await within(article()).findByText("Dana daruratmu cukup untuk tiga bulan.")).toBeVisible();
  });

  it("keeps going when the request to stop fails", async () => {
    const { user } = await openThread([openMessage(messageEvents("data"))]);
    server.use(http.post("*/v1/assistant/messages/:id/cancel", () => HttpResponse.error(), { once: true }));
    await user.click(button("Batalkan"));
    expect(await within(article()).findByRole("alert")).toHaveTextContent("Belum dibatalkan. Iuno belum bisa dihubungi.");
    await user.click(button("Batalkan"));
    await waitFor(() => expect(status()).toBe("Kamu membatalkan pertanyaan ini"));
    const [first, second] = sentOf("POST", /cancel$/);
    expect(second!.key).toBe(first!.key);
  });
});

describe("permission for AI", () => {
  it("explains what is sent to whom, and asks nothing before it is given", async () => {
    const { user, state, container } = await open({ consents: [...NO_AI], aiNotice: "Contoh AI menyimpan permintaan selama 30 hari." });
    const notice = await screen.findByRole("region", { name: "Izinkan AI menjawab pertanyaanmu" });
    const allow = await within(notice).findByRole("button", { name: "Izinkan pemrosesan oleh Contoh AI" });
    expect(notice).toHaveTextContent("Assistant memakai AI dari Contoh AI.");
    expect(notice).toHaveTextContent("Contoh AI menyimpan permintaan selama 30 hari.");
    expect(notice).toHaveTextContent("Teks privasi untuk test.");
    expect(button("Tanyakan")).toBeDisabled();
    expect(kind("Jurnal")).toBeDisabled();
    expect(screen.getByText("Izinkan AI menjawab pertanyaanmu dulu.")).toBeVisible();
    await expectNoAxeViolations(container);

    await user.click(allow);
    await waitFor(() => expect(question()).toHaveFocus());
    expect(state.onboarding.recorded).toEqual([{ type: "ai_processing", provider: "contoh-ai", granted: true, documentVersion: LEGAL_DOCUMENT_VERSIONS.privacy_notice }]);
    expect(screen.queryByRole("region", { name: "Izinkan AI menjawab pertanyaanmu" })).toBeNull();
    expect(button("Tanyakan")).toBeEnabled();
  });

  it("does not take a consent that was given for another provider", async () => {
    await open({ consents: [...NO_AI, "ai_processing"], consentsFor: "penyedia-lama" });
    expect(await screen.findByRole("button", { name: "Izinkan pemrosesan oleh Contoh AI" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Cabut izin AI" })).toBeNull();
  });

  it("never records consent to a text that it does not show", async () => {
    await open({ consents: [...NO_AI] }, { privacyVersion: "0" });
    expect(await screen.findByText(/^Pemberitahuan privasinya sudah diperbarui\./)).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Izinkan pemrosesan/ })).toBeNull();
  });

  it("says when the permission could not be stored", async () => {
    const { user } = await open({ consents: [...NO_AI] });
    server.use(http.post("*/v1/consents", () => HttpResponse.error(), { once: true }));
    await user.click(await screen.findByRole("button", { name: "Izinkan pemrosesan oleh Contoh AI" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Iuno belum bisa dihubungi.");
    await user.click(button("Izinkan pemrosesan oleh Contoh AI"));
    await waitFor(() => expect(button("Tanyakan")).toBeEnabled());
  });

  it("can be withdrawn on the same page", async () => {
    const { user, state } = await open({ consents: [...NO_AI, "ai_processing", "ai_journal_processing"] });
    await user.click(kind("Jurnal"));
    await user.click(button("Cabut izin AI"));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Izinkan AI menjawab pertanyaanmu" })).toHaveFocus());
    expect(state.onboarding.recorded).toEqual([{ type: "ai_processing", provider: "contoh-ai", granted: false }]);
    expect(button("Tanyakan")).toBeDisabled();
    // The journal lost its own permission too, and does not get it back with this one.
    await user.click(await screen.findByRole("button", { name: "Izinkan pemrosesan oleh Contoh AI" }));
    await waitFor(() => expect(button("Tanyakan")).toBeEnabled());
    expect(kind("Jurnal")).toBeDisabled();
    expect(kind("Jurnal")).not.toBeChecked();
  });

  it("turns AI on again where it was turned off", async () => {
    const { user, state } = await open({ settings: makeSettings({ version: 3, aiEnabled: false, updatedAt: "2026-12-20T03:00:00.000Z" }) });
    expect(button("Tanyakan")).toBeDisabled();
    await waitFor(() => expect(button("Nyalakan AI")).toBeEnabled());
    await user.click(button("Nyalakan AI"));
    await waitFor(() => expect(question()).toHaveFocus());
    expect(state.settings).toMatchObject({ aiEnabled: true, version: 4 });
    expect(sentOf("PUT", "/v1/settings")[0]!.ifMatch).toBe('"3"');
    expect(screen.queryByRole("button", { name: "Nyalakan AI" })).toBeNull();
    expect(button("Tanyakan")).toBeEnabled();
  });
});

describe("what a question costs", () => {
  it("shows the estimate and what is left before asking", async () => {
    await open({ budget: { uncertain: "900" } });
    expect(button("Tanyakan")).toHaveAccessibleDescription(/^Sekitar Rp\s150 per pertanyaan\. Sisa budget Rp\s60\.000\.$/);
    const budget = screen.getByRole("region", { name: "Budget AI bulan ini" });
    expect(budget).toHaveTextContent(/TerpakaiRp\s15\.000 dari Rp\s75\.000/);
    expect(budget).toHaveTextContent(/Perkiraan per pertanyaanRp\s150/);
    expect(budget).toHaveTextContent(/Paling mahal per pertanyaanRp\s900/);
    expect(budget).toHaveTextContent(/Rp\s900 di antaranya untuk permintaan yang masih berjalan/);
    expect(within(budget).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "15000");
  });

  it("does not make up a price that is not known", async () => {
    await open({ estimate: null });
    expect(button("Tanyakan")).toHaveAccessibleDescription(/^Biayanya belum bisa diperkirakan\./);
    expect(screen.queryByText("Paling mahal per pertanyaan")).toBeNull();
  });

  it("stops when the budget is used up, and says until when", async () => {
    await openThread([makeMessage()], { obstacle: "budget_used_up", budget: { used: "74950", remaining: "50" } });
    const notice = screen.getByRole("region", { name: "Budget AI bulan ini habis" });
    expect(notice).toHaveTextContent(/Sisanya Rp\s50 dari Rp\s75\.000/);
    expect(notice).toHaveTextContent("mulai tanggal 1 bulan depan");
    expect(button("Tanyakan")).toBeDisabled();
    expect(button("Tanyakan")).toHaveAccessibleDescription("AI belum bisa dipakai. Lihat keterangan di atas.");
    // What was answered before can still be read.
    expect(within(article()).getByText("Dana daruratmu cukup untuk tiga bulan.")).toBeVisible();
  });

  it.each([["not_configured", "OPENAI_API_KEY"], ["no_price", "AI_COMPATIBLE_INPUT_PRICE"], ["not_evaluated", "pnpm ai:eval:live"]] as const)("says what the server lacks: %s", async (obstacle, text) => {
    await open({ obstacle });
    expect(screen.getByRole("region", { name: "Assistant belum bisa menjawab" })).toHaveTextContent(text);
    expect(button("Tanyakan")).toBeDisabled();
  });
});

describe("the data that goes along", () => {
  it("leaves out what is switched off, and has the journal off", async () => {
    const { user, state } = await open({ consents: [...NO_AI, "ai_processing", "ai_journal_processing"] });
    expect(screen.getAllByRole("checkbox").map((box) => (box as HTMLButtonElement).getAttribute("aria-checked"))).toEqual(["true", "true", "true", "true", "false"]);
    await user.click(kind("Tujuan"));
    await user.click(kind("Kondisi keuangan"));
    expect(screen.getByText("Boleh ikut dikirim: Portofolio, Profil risiko.")).toBeVisible();
    await ask(user, "Apakah portofolioku aman?");
    await screen.findByRole("article");
    expect(state.asked[0]!.dataKinds).toEqual(["portfolio", "risk_profile"]);
    // The choice stays for the next one.
    expect(kind("Tujuan")).not.toBeChecked();
  });

  it("can go without any of it", async () => {
    const { user, state } = await open();
    for (const name of ["Portofolio", "Tujuan", "Kondisi keuangan", "Profil risiko"]) await user.click(kind(name));
    expect(screen.getByText("Tidak ada datamu yang ikut dikirim.")).toBeVisible();
    await ask(user, "Apa itu NAB?");
    await screen.findByRole("article");
    expect(state.asked[0]!.dataKinds).toEqual([]);
  });

  it("marks what the last question really took along", async () => {
    await openThread([makeMessage({ dataKinds: ["portfolio", "goals"], sent: makeSent({ dataKinds: ["portfolio"] }) })]);
    expect(screen.getAllByText("Dipakai di pertanyaan terakhir")).toHaveLength(1);
    expect(kind("Portofolio")).toHaveAccessibleDescription(/Dipakai di pertanyaan terakhir/);
  });

  it("says where there is nothing yet, with where to record it", async () => {
    await open({ kinds: { goals: "nothing_recorded" } });
    expect(kind("Tujuan")).toHaveAccessibleDescription(/Belum ada datanya\. Buat tujuan/);
    expect(screen.getByRole("link", { name: "Buat tujuan" })).toHaveAttribute("href", "/goals");
  });

  it("needs a consent of its own for the journal, which does not switch it on", async () => {
    const { user, state } = await open();
    expect(kind("Jurnal")).toBeDisabled();
    await user.click(await screen.findByRole("button", { name: "Izinkan Contoh AI membaca" }));
    await waitFor(() => expect(kind("Jurnal")).toHaveFocus());
    expect(state.onboarding.recorded).toEqual([{ type: "ai_journal_processing", provider: "contoh-ai", granted: true, documentVersion: expect.any(String) }]);
    expect(kind("Jurnal")).not.toBeChecked();
    await user.click(kind("Jurnal"));
    await ask(user, "Apakah alasanku masih berlaku?");
    await screen.findByRole("article");
    expect(state.asked[0]!.dataKinds).toContain("journal");
    await user.click(button("Cabut izin jurnal"));
    await waitFor(() => expect(kind("Jurnal")).toBeDisabled());
    expect(kind("Jurnal")).not.toBeChecked();
    expect(screen.getByText(/^Boleh ikut dikirim:/)).not.toHaveTextContent("Jurnal");
  });

  it("does not claim that the journal goes along once its consent is gone elsewhere", async () => {
    const { user, state, queryClient } = await open({ consents: [...NO_AI, "ai_processing", "ai_journal_processing"] });
    await user.click(kind("Jurnal"));
    expect(screen.getByText(/^Boleh ikut dikirim:/)).toHaveTextContent("Jurnal");
    state.onboarding.consents = state.onboarding.consents.filter(({ type }) => type !== "ai_journal_processing");
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(screen.getByText(/^Boleh ikut dikirim:/)).not.toHaveTextContent("Jurnal"));
  });

  it("says when no entry may be used", async () => {
    await open({ consents: [...NO_AI, "ai_processing", "ai_journal_processing"], kinds: { journal: "no_allowed_entries" } });
    expect(kind("Jurnal")).toHaveAccessibleDescription(/Belum ada entri yang kamu izinkan dibaca AI\. Buka jurnal/);
  });

  it("tries again when the choices could not be loaded", async () => {
    server.use(...assistantHandlers().handlers);
    server.use(http.get("*/v1/assistant/options", ({ request }) => problem(request, 429, PROBLEM_CODES.rateLimitExceeded, "Too many", { retryAfter: 30 }), { once: true }));
    renderPage(page());
    const scope = await screen.findByRole("region", { name: "Data yang boleh dipakai" });
    expect(await within(scope).findByRole("alert")).toHaveTextContent("Coba lagi dalam 30 detik.");
    await userEvent.setup().click(within(scope).getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByRole("checkbox", { name: "Portofolio" })).toBeChecked();
  });
});

describe("earlier conversations", () => {
  const conversations = (count: number): AssistantThread[] => Array.from({ length: count }, (_, index) => {
    const threadId = crypto.randomUUID();
    return makeThread([makeMessage({ id: crypto.randomUUID(), threadId, question: `Pertanyaan ${index + 1}` })]);
  });
  const list = () => screen.getByRole("list", { name: "Percakapan sebelumnya" });

  it("lists them with a way to more, and says how long they stay", async () => {
    const threads = conversations(12);
    const { user } = await open({ threads });
    await screen.findByRole("link", { name: /^Pertanyaan 10/ });
    expect(within(list()).getAllByRole("link")).toHaveLength(10);
    expect(within(list()).getAllByRole("link")[0]).toHaveAttribute("href", `/assistant?thread=${threads[0]!.id}`);
    expect(await screen.findByText(`Percakapan terhapus sendiri ${makeSettings().retentionDays.assistantConversations} hari setelah pertanyaan terakhirnya.`)).toBeVisible();
    await user.click(button("Muat berikutnya"));
    await waitFor(() => expect(within(list()).getAllByRole("link")).toHaveLength(12));
    expect(screen.queryByRole("button", { name: "Muat berikutnya" })).toBeNull();
  });

  it("moves to the newest question of the one that is opened, and to the empty field of a new one", async () => {
    const [first, second] = conversations(2);
    const { user } = await open({ threads: [first!, second!] }, { address: `/assistant?thread=${first!.id}` });
    await user.click(await screen.findByRole("link", { name: /^Pertanyaan 2/ }));
    act(() => window.history.pushState(null, "", `/assistant?thread=${second!.id}`));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Pertanyaan 2" })).toHaveFocus());
    await user.type(question(), "Belum terkirim");
    await user.click(button("Percakapan baru"));
    await waitFor(() => expect(screen.queryByRole("article")).toBeNull());
    await waitFor(() => expect(question()).toHaveFocus());
    expect(question()).toHaveValue("");
  });

  it("deletes the one on screen after a confirmation, and starts afresh", async () => {
    const { user, state } = await openThread([makeMessage()]);
    await user.click(await screen.findByRole("button", { name: "Hapus percakapan: Apakah dana daruratku cukup?" }));
    const dialog = await screen.findByRole("dialog", { name: "Hapus percakapan ini?" });
    expect(dialog).toHaveTextContent("Ini tidak bisa dikembalikan.");
    await expectNoAxeViolations(dialog);
    await user.click(within(dialog).getByRole("button", { name: "Kembali" }));
    expect(state.threads).toHaveLength(1);
    await user.click(button("Hapus percakapan: Apakah dana daruratku cukup?"));
    await user.click(await screen.findByRole("button", { name: "Ya, hapus" }));
    expect(await screen.findByText("Percakapan dihapus")).toBeVisible();
    expect(state.threads).toEqual([]);
    expect(window.location.search).toBe("");
    expect(screen.queryByRole("article")).toBeNull();
    expect(screen.getByRole("heading", { name: "Percakapan sebelumnya" })).toHaveFocus();
    expect(await screen.findByText(/^Belum ada\. Pertanyaanmu tersimpan/)).toBeVisible();
  });

  it("keeps the one on screen when another is deleted, and repeats a failed try with the same key", async () => {
    const threads = conversations(2);
    const { user, state } = await open({ threads }, { address: `/assistant?thread=${threads[0]!.id}` });
    server.use(http.delete("*/v1/assistant/threads/:id", () => HttpResponse.error(), { once: true }));
    await user.click(await screen.findByRole("button", { name: "Hapus percakapan: Pertanyaan 2" }));
    await user.click(await screen.findByRole("button", { name: "Ya, hapus" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Iuno belum bisa dihubungi.");
    await user.click(button("Coba hapus lagi"));
    await waitFor(() => expect(state.threads.map(({ id }) => id)).toEqual([threads[0]!.id]));
    const [first, second] = sentOf("DELETE", threads[1]!.id);
    expect(second!.key).toBe(first!.key);
    expect(window.location.search).toBe(`?thread=${threads[0]!.id}`);
    expect(await screen.findByRole("article", { name: "Pertanyaan 1" })).toBeVisible();
  });

  it("tells one that is gone from one that could not be loaded", async () => {
    const { user } = await open({}, { address: `/assistant?thread=${crypto.randomUUID()}` });
    expect(await screen.findByRole("heading", { name: "Percakapan tidak ditemukan" })).toBeVisible();
    await user.click(button("Mulai percakapan baru"));
    await waitFor(() => expect(question()).toHaveFocus());
  });

  it("tries again when a conversation could not be loaded", async () => {
    const thread = makeThread();
    const api = assistantHandlers({ threads: [thread] });
    server.use(...api.handlers);
    server.use(http.get("*/v1/assistant/threads/:id", ({ request }) => problem(request, 503, PROBLEM_CODES.assistantUnavailable, "Sebagian percakapan belum bisa dibuka, karena kuncinya belum dipasang di server."), { once: true }));
    window.history.replaceState(null, "", `/assistant?thread=${thread.id}`);
    renderPage(page());
    expect(await screen.findByText("Sebagian percakapan belum bisa dibuka, karena kuncinya belum dipasang di server.")).toBeVisible();
    await userEvent.setup().click(button("Coba lagi"));
    expect(await screen.findByRole("article")).toBeVisible();
  });
});

it("says what to do when the server cannot keep conversations", async () => {
  server.use(...assistantHandlers().handlers);
  const detail = "Assistant belum aktif. Isi JOURNAL_ENCRYPTION_KEYS di server dulu, karena percakapan disimpan terenkripsi.";
  server.use(http.get("*/v1/assistant/options", ({ request }) => problem(request, 503, PROBLEM_CODES.assistantUnavailable, detail)));
  renderPage(page());
  expect(await screen.findByRole("heading", { name: "Assistant belum bisa dipakai" })).toBeVisible();
  expect(screen.getByText(detail)).toBeVisible();
  expect(screen.queryByRole("textbox")).toBeNull();
});

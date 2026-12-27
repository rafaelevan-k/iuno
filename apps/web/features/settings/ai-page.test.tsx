import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CONSENT_DOCUMENT_VERSIONS } from "@iuno/domain/profile";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { makeSettings } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { FIRST_AI, makeModel, MODELS, SECOND_AI, settingsHandlers } from "@/test/settings-handlers";
import { AiSettingsPage } from "./ai-page";

const privacyNotice = { version: CONSENT_DOCUMENT_VERSIONS.ai_processing as string, content: "# Pemberitahuan privasi\n\nIsi pemberitahuan." };

function start(options: Parameters<typeof settingsHandlers>[0] = {}, notice = privacyNotice) {
  const { state, handlers } = settingsHandlers(options);
  server.use(...handlers);
  return { state, user: userEvent.setup(), ...renderPage(<AiSettingsPage privacyNotice={notice} />) };
}
const model = async (name: string) => within((await screen.findByRole("heading", { level: 4, name })).closest("li")!);
const region = async (name: string) => within(await screen.findByRole("region", { name }));

describe("choosing a model", () => {
  it("shows which one is in use, and switches within a provider without asking again", async () => {
    const { state, user, container } = start();
    expect((await model("Contoh 1")).getByText("Utama")).toBeVisible();
    expect(await screen.findByText("Siap dipakai dengan Contoh 1 dari Contoh AI.")).toBeVisible();
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole("button", { name: "Jadikan Contoh 2 model utama" }));
    await waitFor(() => expect(state.settings.aiModel).toEqual({ provider: FIRST_AI.id, id: "contoh-2" }));
    expect(await (await model("Contoh 2")).findByText("Utama")).toBeVisible();
    expect(state.onboarding.recorded).toEqual([]);

    // The default of the server is followed, not written down.
    await user.click(screen.getByRole("button", { name: "Jadikan Contoh 1 model utama" }));
    await waitFor(() => expect(state.settings.aiModel).toBeNull());
  });

  it("asks for consent before a new provider gets anything", async () => {
    const { state, user } = start();
    await user.click(await screen.findByRole("button", { name: "Jadikan Kedua 1 model utama" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Izinkan AI Kedua memproses datamu?" }));
    expect(dialog.getByText(SECOND_AI.notice)).toBeVisible();
    expect(await dialog.findByText(`Baca pemberitahuan privasi versi ${privacyNotice.version}`)).toBeVisible();
    expect(state.settings.aiModel).toBeNull();
    await expectNoAxeViolations(document.body);

    await user.click(dialog.getByRole("button", { name: "Izinkan AI Kedua" }));
    await waitFor(() => expect(state.settings.aiModel).toEqual({ provider: SECOND_AI.id, id: "kedua-1" }));
    expect(state.onboarding.recorded).toEqual([{ type: "ai_processing", provider: SECOND_AI.id, granted: true, documentVersion: privacyNotice.version }]);
    expect(await screen.findByText("Siap dipakai dengan Kedua 1 dari AI Kedua.")).toBeVisible();
  });

  it("changes nothing when the user does not agree", async () => {
    const { state, user } = start();
    await user.click(await screen.findByRole("button", { name: "Jadikan Kedua 1 model cadangan" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Batal" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(state.settings).toMatchObject({ version: 0, aiModel: null, aiBackupModel: null });
    expect(state.onboarding.recorded).toEqual([]);
  });

  it("does not record consent to a text that is not shown", async () => {
    const { state, user } = start({}, { ...privacyNotice, version: "0" });
    await user.click(await screen.findByRole("button", { name: "Jadikan Kedua 1 model utama" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(await dialog.findByRole("alert")).toHaveTextContent("Pemberitahuan privasinya sudah diperbarui.");
    expect(dialog.queryByRole("button", { name: "Izinkan AI Kedua" })).toBeNull();
    expect(state.onboarding.recorded).toEqual([]);
  });

  it("never keeps one model as both the main one and its backup", async () => {
    const { state, user } = start({ settings: makeSettings({ aiBackupModel: { provider: FIRST_AI.id, id: "contoh-2" } }) });
    expect((await model("Contoh 2")).getByText("Cadangan")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Jadikan Contoh 2 model utama" }));
    await waitFor(() => expect(state.settings).toMatchObject({ aiModel: { id: "contoh-2" }, aiBackupModel: null }));
  });

  it("adds a backup and lets go of it", async () => {
    const { state, user } = start();
    await user.click(await screen.findByRole("button", { name: "Jadikan Contoh 2 model cadangan" }));
    await waitFor(() => expect(state.settings.aiBackupModel).toEqual({ provider: FIRST_AI.id, id: "contoh-2" }));
    await user.click(await screen.findByRole("button", { name: "Lepas Contoh 2 dari cadangan" }));
    await waitFor(() => expect(state.settings.aiBackupModel).toBeNull());
  });

  it("offers consent for the model in use", async () => {
    const { state, user } = start({ consents: ["privacy_notice", "disclaimer"] });
    expect(await screen.findByText("Belum bisa dipakai, karena kamu belum mengizinkan pemrosesan oleh AI.")).toBeVisible();
    await user.click((await model("Contoh 1")).getByRole("button", { name: "Izinkan Contoh AI" }));
    await user.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "Izinkan Contoh AI" }));
    expect(await screen.findByText("Siap dipakai dengan Contoh 1 dari Contoh AI.")).toBeVisible();
    expect(state.settings.version).toBe(0);
  });

  it.each([
    ["without a price", { obstacle: "no_price" as const, prices: null, typicalCost: null }, "Belum bisa dipilih. Harganya belum diisi di server, jadi budgetmu tidak bisa dijaga. Isi AI_COMPATIBLE_INPUT_PRICE dan AI_COMPATIBLE_OUTPUT_PRICE di berkas .env."],
    ["that was never judged", { obstacle: "not_evaluated" as const, evaluation: { status: "none" as const, judgedOn: null } }, "Belum bisa dipilih. Belum dinilai dengan evaluasi Iuno. Jalankan pnpm ai:eval:live di server."],
    ["that failed its evaluation", { obstacle: "not_evaluated" as const, evaluation: { status: "failed" as const, judgedOn: "2026-12-24" } }, "Belum bisa dipilih. Tidak lolos evaluasi Iuno, jadi jawabannya belum bisa dipercaya."],
  ])("explains why a model %s cannot be chosen", async (_name, overrides, text) => {
    start({ models: [...MODELS.slice(0, 1), makeModel({ provider: SECOND_AI, id: "kedua-1", name: "Kedua 1", ...overrides })] });
    const row = await model("Kedua 1");
    expect(row.getByText("Belum bisa dipilih.").closest("p")).toHaveTextContent(text);
    expect(row.queryByRole("button")).toBeNull();
  });
});

it("says once for a whole provider that its key is missing", async () => {
  start({ models: [MODELS[0]!, makeModel({ provider: SECOND_AI, id: "kedua-1", name: "Kedua 1", obstacle: "not_configured" }), makeModel({ provider: SECOND_AI, id: "kedua-2", name: "Kedua 2", obstacle: "not_configured" })] });
  const provider = await region("AI Kedua");
  expect(provider.getByText("Belum bisa dipilih.").closest("p")).toHaveTextContent("Belum bisa dipilih. API key-nya belum ada di server. Isi OPENAI_API_KEY di berkas .env, lalu nyalakan ulang API-nya.");
  expect(provider.getByText("Setelah itu tersedia Kedua 1, Kedua 2.")).toBeVisible();
  expect(provider.queryByRole("button")).toBeNull();
});

it("lets go of a backup whose key is gone", async () => {
  const { state, user } = start({ settings: makeSettings({ aiBackupModel: { provider: SECOND_AI.id, id: "kedua-1" } }), models: [MODELS[0]!, makeModel({ provider: SECOND_AI, id: "kedua-1", name: "Kedua 1", obstacle: "not_configured" })] });
  const row = await model("Kedua 1");
  expect(row.getAllByRole("button")).toHaveLength(1);
  await user.click(row.getByRole("button", { name: "Lepas Kedua 1 dari cadangan" }));
  await waitFor(() => expect(state.settings.aiBackupModel).toBeNull());
});

it("has no field for an API key and says where it goes", async () => {
  start();
  expect((await region("API key")).getByText(/API key tidak bisa diisi dari halaman ini/)).toBeVisible();
  expect(screen.queryByLabelText(/key/i, { selector: "input" })).toBeNull();
});

it("switches AI off and on right away", async () => {
  const { state, user } = start();
  const toggle = await screen.findByRole("switch", { name: "Pakai AI" });
  await user.click(toggle);
  await waitFor(() => expect(state.settings.aiEnabled).toBe(false));
  expect(toggle).not.toBeChecked();
  expect(toggle).toHaveFocus();
  await user.click(toggle);
  await waitFor(() => expect(state.settings.aiEnabled).toBe(true));
});

describe("the monthly budget", () => {
  it("is saved within its limits", async () => {
    const { state, user } = start();
    const budget = await region("Budget per bulan");
    const field = budget.getByLabelText("Paling banyak");
    await waitFor(() => expect(field).toHaveAccessibleDescription(/^Cukup untuk sekitar \d+ rekomendasi/));
    await user.clear(field);
    await user.type(field, "1000001");
    await user.click(budget.getByRole("button", { name: "Simpan budget" }));
    expect(field).toHaveFocus();
    expect(field).toBeInvalid();
    expect(state.settings.version).toBe(0);

    await user.clear(field);
    await user.type(field, "1000");
    expect(field).toHaveAccessibleDescription(/^Terlalu kecil/);
    await user.clear(field);
    await user.type(field, "35000");
    expect(field).toHaveAccessibleDescription("Cukup untuk sekitar 100 rekomendasi dengan model yang dipakai sekarang.");
    await user.click(budget.getByRole("button", { name: "Simpan budget" }));
    await waitFor(() => expect(state.settings).toMatchObject({ monthlyAiBudget: "35000", version: 1 }));
  });

  it("says what each provider cost", async () => {
    start({ usage: {
      budget: { limit: "75000", used: "18000", uncertain: "500", remaining: "57000" },
      byModel: [
        { provider: { id: FIRST_AI.id, name: FIRST_AI.name }, model: "contoh-1", requests: 12, failed: 1, inputTokens: 40000, outputTokens: 6000, cost: "15000" },
        { provider: { id: SECOND_AI.id, name: SECOND_AI.name }, model: "kedua-1", requests: 2, failed: 0, inputTokens: 8000, outputTokens: 1000, cost: "3000" },
      ],
    } });
    const usage = await region("Pemakaian bulan ini");
    const second = within(await usage.findByRole("region", { name: "AI Kedua" }));
    expect(second.getByText("2 permintaan")).toBeVisible();
    expect(within(usage.getByRole("region", { name: "Contoh AI" })).getByText("12 permintaan, 1 tanpa jawaban yang bisa dipakai")).toBeVisible();
    expect(usage.getByRole("progressbar", { name: "Budget AI yang terpakai" })).toHaveAttribute("aria-valuenow", "18000");
  });
});

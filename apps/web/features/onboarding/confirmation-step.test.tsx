import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { readLegalDocuments } from "@/lib/legal-documents";
import { expectNoAxeViolations } from "@/test/axe";
import { inMonths, makeGoal } from "@/test/goal-handlers";
import { scenarios } from "@/test/handlers";
import { COMPLETE_PROFILE, onboardingHandlers } from "@/test/onboarding-handlers";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { Onboarding } from "./onboarding";

const documents = await readLegalDocuments();

beforeEach(() => window.history.replaceState(null, "", "/onboarding"));

function open(initial: Parameters<typeof onboardingHandlers>[0] = {}) {
  const api = onboardingHandlers({ consents: ["privacy_notice", "disclaimer"], profile: COMPLETE_PROFILE, step: "confirmation", ...initial });
  server.use(...api.handlers);
  return { user: userEvent.setup(), state: api.state, ...renderPage(<Onboarding documents={documents} />, { landmark: false }) };
}

const finish = () => screen.findByRole("button", { name: "Selesai dan buka Dashboard" });
const section = async (name: string) => within(await screen.findByRole("region", { name }));
const answer = (part: ReturnType<typeof within>, term: string) => part.getByText(term).nextElementSibling;
const isOnStep = (number: number) => waitFor(() => expect(screen.getByText(`Langkah ${number} dari 6`)).toBeInTheDocument());

describe("the confirmation", () => {
  it("shows every answer", async () => {
    const { container, user } = open({ consents: ["privacy_notice", "disclaimer", "ai_processing"], goals: [makeGoal(), makeGoal({ name: "Laptop", priority: 2 }, { id: "00000000-0000-4000-8000-000000000199" })] });
    const consents = await section("Persetujuan");
    expect(answer(consents, "Pemberitahuan privasi")).toHaveTextContent(/^Disetujui 22 Des/);
    expect(answer(consents, "Penjelasan dari AI oleh Contoh AI")).toHaveTextContent(/^Disetujui/);

    const baseline = await section("Kondisi keuangan");
    for (const term of ["Pemasukan per bulan", "Pengeluaran per bulan", "Total utang", "Dana darurat saat ini", "Target dana darurat", "Budget investasi per bulan", "Kebutuhan likuiditas"]) expect(answer(baseline, term)).toHaveTextContent(/^Rp/);

    const risk = await section("Profil risiko");
    expect(risk.getByText("Batas risiko").nextElementSibling).toHaveTextContent(/^\d+ dari 100$/);
    await user.click(risk.getByText("Lihat 14 jawabanmu"));
    expect(answer(risk, "Seberapa stabil pemasukanmu?")).toHaveTextContent(/\S/);

    const goals = await section("Tujuan");
    expect(goals.getAllByRole("heading", { level: 3 }).map((title) => title.textContent)).toEqual(["Dana pendidikan", "Laptop"]);
    expect((await section("Portofolio awal")).getByText("Nilai portofolio")).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it("says what was left out", async () => {
    server.use(...scenarios.empty());
    open();
    expect(answer(await section("Persetujuan"), "Penjelasan dari AI oleh Contoh AI")).toHaveTextContent("Tidak diizinkan");
    expect((await section("Portofolio awal")).getByText(/^Belum ada transaksi yang dicatat\./)).toBeInTheDocument();
  });

  it.each([["persetujuan", 1], ["kondisi keuangan", 2], ["profil risiko", 3], ["tujuan", 4], ["portofolio awal", 5]])("opens the step to change %s", async (name, number) => {
    const { user } = open();
    await user.click(await screen.findByRole("button", { name: `Ubah ${name}` }));
    await isOnStep(number);
  });

  it("finishes the onboarding and opens the dashboard", async () => {
    const { user, state } = open();
    expect(state.completed).toBe(false);
    await user.click(await finish());
    await waitFor(() => expect(window.location.pathname).toBe("/dashboard"));
    expect(state.completed).toBe(true);
  });

  it("stays when finishing fails", async () => {
    const { user, state } = open();
    const button = await finish();
    server.use(http.patch("*/v1/onboarding", () => HttpResponse.error(), { once: true }));
    await user.click(button);
    expect(await screen.findByRole("alert")).toHaveTextContent("belum dapat dijangkau");
    expect(window.location.pathname).toBe("/onboarding");
    await user.click(await finish());
    await waitFor(() => expect(state.completed).toBe(true));
  });

  it("returns to what is missing when the API still needs something", async () => {
    const { user, state } = open();
    const button = await finish();
    state.goal.goals = [];
    server.use(http.patch("*/v1/onboarding", async ({ request }) => (await request.clone().json() as { completed?: true }).completed ? HttpResponse.json({}, { status: 400 }) : undefined));
    await user.click(button);
    await isOnStep(4);
    expect(state.completed).toBe(false);
  });

  it.each(["consents", "profile/financial-baselines/current", "risk-assessments/questionnaire", "risk-assessments/current", "goals", "portfolio/summary"])("cannot be finished while %s could not be loaded", async (path) => {
    const { user } = open();
    server.use(http.get(`*/v1/${path}`, () => HttpResponse.error()));
    expect(await screen.findByRole("alert")).toHaveTextContent("Jawabanmu belum dapat dimuat");
    expect(screen.queryByRole("button", { name: "Selesai dan buka Dashboard" })).toBeNull();
    expect(screen.getByRole("button", { name: "Kembali" })).toBeEnabled();
    server.use(...onboardingHandlers({ consents: ["privacy_notice", "disclaimer"], profile: COMPLETE_PROFILE, step: "confirmation" }).handlers, ...scenarios.empty());
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await finish()).toBeEnabled();
  });
});

it("goes from the first consent to the dashboard", async () => {
  server.use(...scenarios.empty());
  const { user, state } = open({ consents: [], profile: {}, step: undefined });
  const press = async (name: string) => user.click(await screen.findByRole("button", { name }));
  await user.click(await screen.findByRole("checkbox", { name: /menyetujui pemrosesan data/ }));
  await user.click(screen.getByRole("checkbox", { name: /memahami batasan Iuno/ }));
  await press("Simpan dan lanjutkan");

  await isOnStep(2);
  for (const [name, amount] of [["Pemasukan per bulan", "2200000"], ["Pengeluaran per bulan", "1500000"], ["Total utang", "0"], ["Dana darurat saat ini", "1000000"], ["Budget investasi per bulan", "200000"]] as const) {
    await user.type(await screen.findByRole("textbox", { name }), amount);
  }
  await press("Simpan dan lanjutkan");

  await isOnStep(3);
  for (let part = 1; part <= 5; part += 1) {
    for (const group of await screen.findAllByRole("radiogroup")) await user.click(within(group).getAllByRole("radio")[1] ?? group);
    await press(part < 5 ? "Berikutnya" : "Lihat hasil");
  }
  await press("Lanjutkan");

  await isOnStep(4);
  await user.type(await screen.findByRole("textbox", { name: "Nama tujuan" }), "Biaya wisuda");
  await user.type(screen.getByRole("textbox", { name: "Target" }), "2400000");
  await user.type(screen.getByLabelText("Tanggal target"), inMonths(12));
  await press("Simpan tujuan");
  await press("Lanjutkan");

  await isOnStep(5);
  await press("Lewati langkah ini");

  await isOnStep(6);
  expect(answer(await section("Kondisi keuangan"), "Budget investasi per bulan")).toHaveTextContent("Rp 200.000");
  expect((await section("Tujuan")).getByRole("article", { name: "Biaya wisuda" })).toHaveTextContent("Rp 200.000");
  await user.click(await finish());
  await waitFor(() => expect(window.location.pathname).toBe("/dashboard"));
  expect(state).toMatchObject({ completed: true, step: "confirmation" });
  expect(state.goal.saved).toHaveLength(1);
}, 20_000);

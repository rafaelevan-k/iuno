import type { RiskAssessment } from "@iuno/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { baseline } from "@/test/fixtures";
import { onboardingHandlers } from "@/test/onboarding-handlers";
import { renderPage } from "@/test/render";
import { answerAll, assess, riskQuestionnaire } from "@/test/risk-profile-handlers";
import { server } from "@/test/server";
import { RiskProfile } from "./risk-profile";
import type { RiskAnswers } from "./risk-questionnaire";

const ASSESSMENTS = "*/v1/risk-assessments";
const SECTIONS = ["Kemampuan finansial", "Kemauan", "Toleransi rugi", "Pengetahuan", "Jangka waktu"];
const CAUTIOUS = answerAll(0);

/** A page other than the onboarding, as the settings page will be. */
function Page({ answers: initial, onContinue }: { answers?: RiskAnswers; onContinue?: () => void }) {
  const [answers, setAnswers] = useState(initial);
  return <><h1>Profil risiko</h1><RiskProfile answers={answers} onAnswersChange={setAnswers} {...(onContinue ? { onContinue } : {})} /></>;
}

function open({ answers, onContinue, ...initial }: Parameters<typeof onboardingHandlers>[0] & React.ComponentProps<typeof Page> = {}) {
  const api = onboardingHandlers(initial);
  server.use(...api.handlers);
  return { user: userEvent.setup(), state: api.state.risk, ...renderPage(<Page {...(answers ? { answers } : {})} {...(onContinue ? { onContinue } : {})} />) };
}

const promptOf = (id: string) => riskQuestionnaire.questions.find((question) => question.id === id)?.prompt ?? id;
const question = (id: string) => screen.findByRole("radiogroup", { name: promptOf(id) });
const choice = async (id: string, option: number) => {
  const radio = within(await question(id)).getAllByRole("radio")[option];
  if (!radio) throw new Error(`${id} has no option ${option}`);
  return radio;
};
const button = (name: string) => screen.getByRole("button", { name });
const title = (name: string) => screen.findByRole("heading", { name });
const without = (...ids: string[]) => Object.fromEntries(Object.entries(CAUTIOUS).filter(([id]) => !ids.includes(id)));

/** Everything is answered, so this only walks through the screens. */
async function submit(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole("button", { name: /^(Berikutnya|Lihat hasil)$/ });
  while (screen.queryByRole("button", { name: "Berikutnya" })) await user.click(button("Berikutnya"));
  await user.click(button("Lihat hasil"));
}

describe("the questions", () => {
  it("asks one dimension per screen and sends every answer once", async () => {
    const { user, state, container } = open();
    for (const [index, name] of SECTIONS.entries()) {
      const heading = await title(name);
      expect(screen.getByText(`Bagian ${index + 1} dari 5`)).toBeInTheDocument();
      if (index > 0) expect(heading).toHaveFocus();
      const dimension = ["capacity", "willingness", "lossTolerance", "knowledge", "horizon"][index];
      const questions = riskQuestionnaire.questions.filter((item) => item.dimension === dimension);
      expect(screen.getAllByRole("radiogroup")).toHaveLength(questions.length);
      for (const item of questions) await user.click(await choice(item.id, 1));
      if (index === 2) await expectNoAxeViolations(container);
      await user.click(button(index === 4 ? "Lihat hasil" : "Berikutnya"));
    }
    expect(await title("Batas risikomu")).toHaveFocus();
    expect(state.assessments).toEqual([{ questionnaireVersion: riskQuestionnaire.version, answers: answerAll(1) }]);
  });

  it("chooses nothing in advance", async () => {
    open();
    await title("Kemampuan finansial");
    for (const radio of screen.getAllByRole("radio")) expect(radio).not.toBeChecked();
  });

  it("moves the focus to the first question without an answer", async () => {
    const { user } = open();
    await user.click(await choice("income_stability", 0));
    await user.click(button("Berikutnya"));
    expect(await choice("emergency_cover", 0)).toHaveFocus();
    expect(await question("emergency_cover")).toBeInvalid();
    expect(await question("emergency_cover")).toHaveAccessibleDescription("Pilih satu jawaban.");
    expect(await question("income_stability")).toBeValid();
    expect(await title("Kemampuan finansial")).toBeInTheDocument();

    // Answering it is enough to take the message away; pressing again finds the next one.
    await user.click(await choice("emergency_cover", 2));
    expect(await question("emergency_cover")).toBeValid();
    await user.click(button("Berikutnya"));
    expect(await choice("debt_burden", 0)).toHaveFocus();
    await user.click(await choice("income_stability", 1));
    await user.click(button("Berikutnya"));
    expect(await choice("debt_burden", 0)).toHaveFocus();
  });

  it("opens where the answers stopped, and returns to an earlier screen from the last one", async () => {
    const { user, state } = open({ answers: without("diversification") });
    await title("Pengetahuan");
    expect(await choice("experience", 0)).toBeChecked();
    // Skipping ahead is not possible, but going back is.
    await user.click(button("Kembali"));
    expect(await title("Toleransi rugi")).toHaveFocus();
    await user.click(button("Berikutnya"));
    await user.click(await choice("diversification", 1));
    await submit(user);
    await title("Batas risikomu");
    expect(state.assessments[0]?.answers).toEqual({ ...CAUTIOUS, diversification: "equity_fund" });
  });

  it("can be answered with the keyboard alone", async () => {
    const { user } = open();
    (await choice("income_stability", 0)).focus();
    await user.keyboard(" ");
    expect(await choice("income_stability", 0)).toBeChecked();
    // Radix moves the focus a moment after the key goes down, so it is held until then.
    await user.keyboard("{ArrowDown>}");
    await waitFor(async () => expect(await choice("income_stability", 1)).toBeChecked());
    await user.keyboard("{/ArrowDown}");
    expect(await choice("income_stability", 1)).toHaveFocus();
    await user.tab();
    expect(await choice("emergency_cover", 0)).toHaveFocus();
  });

  it.each([
    ["a year of the own budget", { baseline }, /Rp\s2\.400\.000, yaitu budget investasimu selama setahun/, /Turun Rp\s480\.000, tersisa Rp\s1\.920\.000/],
    ["Rp1.000.000 without a baseline", {}, /Rp\s1\.000\.000, karena budget investasimu belum ada/, /Turun Rp\s200\.000, tersisa Rp\s800\.000/],
    ["Rp1.000.000 for a budget of zero", { baseline: { ...baseline, investableBudget: "0" } }, /Rp\s1\.000\.000, karena budget investasimu belum ada/, /Turun Rp\s200\.000, tersisa Rp\s800\.000/],
  ])("shows losses in Rupiah on %s", async (_name, initial, basis, loss) => {
    open({ ...initial, answers: without("largest_loss") });
    await waitFor(async () => expect(await question("largest_loss")).toHaveAccessibleDescription(basis));
    expect(screen.getByRole("radio", { name: loss })).toHaveAccessibleName(/^Sekitar 20%/);
    expect(await question("loss_reaction")).not.toHaveAccessibleDescription();
  });
});

describe("the result", () => {
  const scoreOf = (name: string) => screen.getByRole("heading", { name }).closest("li");

  it("shows the five scores and the limit as the server sends them", async () => {
    // Not what the answers add up to, so a page that calculates by itself would show something else.
    const scores = { capacity: 41, willingness: 77, lossTolerance: 12, knowledge: 93, horizon: 58 };
    const { user, container } = open({ answers: CAUTIOUS });
    server.use(http.post(ASSESSMENTS, () => HttpResponse.json(assess(CAUTIOUS, { scores, riskLimitScore: 41, maxInstrumentRiskLevel: 3 }), { status: 201 })));
    await submit(user);

    const limit = await screen.findByRole("region", { name: "Batas risikomu" });
    expect(limit).toHaveTextContent("41 dari 100");
    expect(limit).toHaveTextContent("bertingkat risiko 3 dari 7");
    expect(limit).toHaveTextContent("22 Des 2026");
    for (const [name, score] of [["Kemampuan finansial", 41], ["Kemauan", 77], ["Toleransi rugi", 12], ["Pengetahuan", 93], ["Jangka waktu", 58]] as const) {
      expect(scoreOf(name)).toHaveTextContent(`${score} dari 100`);
    }
    expect(scoreOf("Kemampuan finansial")).toHaveTextContent("Menentukan batas");
    expect(screen.getAllByText("Menentukan batas")).toHaveLength(1);
    await expectNoAxeViolations(container);
  });

  it.each([
    [{ capacity: 30, willingness: 80 }, /^Kemampuan finansialmu lebih rendah daripada kemauanmu/, 1],
    [{ capacity: 80, willingness: 30 }, /^Kemauanmu lebih rendah daripada kemampuan finansialmu/, 1],
    [{ capacity: 30, willingness: 30 }, /bernilai sama, jadi keduanya menentukan/, 2],
  ])("explains why %o gives the lowest one", async (pair, reason, marked) => {
    open({ assessment: assess(CAUTIOUS, { scores: { lossTolerance: 5, knowledge: 5, horizon: 5, ...pair }, riskLimitScore: 30, maxInstrumentRiskLevel: 3 }) });
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(screen.getAllByText("Menentukan batas")).toHaveLength(marked);
  });

  it.each<[RiskAssessment["reassessmentReasons"][number], RegExp]>([
    ["OLDER_THAN_12_MONTHS", /sudah lebih dari 12 bulan/],
    ["BASELINE_CHANGED", /berubah besar sejak penilaian ini/],
  ])("asks to answer again for %s, and accepts the same answers", async (reason, text) => {
    const { user, state } = open({ assessment: assess(CAUTIOUS, { reassessmentReasons: [reason] }) });
    expect(await screen.findByText(text)).toBeInTheDocument();
    await user.click(button("Ubah jawaban"));
    await submit(user);
    await title("Batas risikomu");
    expect(state.assessments).toHaveLength(1);
    await waitFor(() => expect(screen.queryByText(text)).toBeNull());
  });

  it("continues only when the page has somewhere to go", async () => {
    const onContinue = vi.fn();
    const { user, unmount } = open({ assessment: assess(CAUTIOUS), onContinue });
    await user.click(await screen.findByRole("button", { name: "Lanjutkan" }));
    expect(onContinue).toHaveBeenCalledOnce();
    unmount();
    open({ assessment: assess(CAUTIOUS) });
    await title("Batas risikomu");
    expect(screen.queryByRole("button", { name: "Lanjutkan" })).toBeNull();
  });
});

describe("answering again", () => {
  it("starts from the earlier answers and adds a version", async () => {
    const { user, state } = open({ assessment: assess(CAUTIOUS, { version: 4 }) });
    await user.click(await screen.findByRole("button", { name: "Ubah jawaban" }));
    expect(await title("Kemampuan finansial")).toHaveFocus();
    expect(await choice("income_stability", 0)).toBeChecked();
    await user.click(await choice("income_stability", 3));
    await submit(user);
    expect(await title("Batas risikomu")).toHaveFocus();
    expect(state.assessment?.version).toBe(5);
    expect(state.assessments[0]?.answers).toEqual({ ...CAUTIOUS, income_stability: "stable" });
  });

  it("adds no version without a change", async () => {
    const { user, state } = open({ assessment: assess(CAUTIOUS) });
    await user.click(await screen.findByRole("button", { name: "Ubah jawaban" }));
    await submit(user);
    await title("Batas risikomu");
    expect(state.assessments).toEqual([]);
  });

  it("can be cancelled", async () => {
    const { user, state } = open({ assessment: assess(CAUTIOUS) });
    await user.click(await screen.findByRole("button", { name: "Ubah jawaban" }));
    await user.click(await choice("income_stability", 3));
    await user.click(button("Kembali"));
    expect(await title("Batas risikomu")).toHaveFocus();
    await user.click(button("Ubah jawaban"));
    expect(await choice("income_stability", 0)).toBeChecked();
    expect(state.assessments).toEqual([]);
  });

  it("starts empty when the answers belong to another questionnaire", async () => {
    const { user } = open({ assessment: assess(CAUTIOUS, { questionnaireVersion: "2025-01" }) });
    await user.click(await screen.findByRole("button", { name: "Ubah jawaban" }));
    await title("Kemampuan finansial");
    for (const radio of screen.getAllByRole("radio")) expect(radio).not.toBeChecked();
  });
});

describe("when something fails", () => {
  it("keeps the answers and the key when the answer of the server was lost", async () => {
    const { user, state } = open({ answers: CAUTIOUS });
    const keys: (string | null)[] = [];
    server.use(http.post(ASSESSMENTS, ({ request }) => { keys.push(request.headers.get("Idempotency-Key")); return HttpResponse.error(); }));
    await submit(user);
    expect(await screen.findByRole("alert")).toHaveTextContent("belum dapat dijangkau");
    expect(await choice("time_until_use", 0)).toBeChecked();
    await user.click(button("Lihat hasil"));
    await waitFor(() => expect(keys).toHaveLength(2));
    expect(keys[1]).toBe(keys[0]);

    await screen.findByRole("alert");
    await user.click(await choice("time_until_use", 1));
    await user.click(button("Lihat hasil"));
    await waitFor(() => expect(keys).toHaveLength(3));
    expect(keys[2]).not.toBe(keys[0]);
    expect(state.assessments).toEqual([]);
  });

  it("does not replace a newer assessment unnoticed", async () => {
    const { user, state } = open({ assessment: assess(CAUTIOUS) });
    await user.click(await screen.findByRole("button", { name: "Ubah jawaban" }));
    await user.click(await choice("income_stability", 3));
    state.assessment = assess(answerAll(2), { version: 2 });
    await submit(user);
    expect(await screen.findByRole("alert")).toHaveTextContent("sudah dinilai dari tempat lain");
    expect(state.assessments).toEqual([]);

    await user.click(button("Lihat hasil"));
    await title("Batas risikomu");
    expect(state.assessment.version).toBe(3);
  });

  it("asks only what is missing after the questionnaire changed", async () => {
    const { user, state } = open({ answers: CAUTIOUS });
    await title("Kemampuan finansial");
    const [first, ...rest] = riskQuestionnaire.questions;
    if (!first) throw new Error("the questionnaire is empty");
    // The same question with other options: the old choice no longer means anything.
    state.questionnaire = { version: "2027-01", questions: [{ ...first, options: first.options.map((option) => ({ ...option, id: `new_${option.id}` })) }, ...rest] };
    await submit(user);
    expect(await screen.findByRole("alert")).toHaveTextContent("Kuesionernya sudah diperbarui");
    expect(state.assessments).toEqual([]);

    await waitFor(async () => {
      await user.click(button("Lihat hasil"));
      expect(await title("Kemampuan finansial")).toBeInTheDocument();
    });
    expect(await choice("income_stability", 0)).toHaveFocus();
    expect(await question("income_stability")).toBeInvalid();
    expect(await choice("emergency_cover", 0)).toBeChecked();
  });

  it.each(["/questionnaire", "/current"])("recovers when %s could not be loaded", async (path) => {
    let fails = true;
    server.use(...onboardingHandlers().handlers);
    server.use(http.get(`${ASSESSMENTS}${path}`, () => fails ? HttpResponse.error() : undefined));
    const user = userEvent.setup();
    renderPage(<Page />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Profil risiko belum dapat dimuat");
    expect(screen.queryByRole("radiogroup")).toBeNull();
    fails = false;
    await user.click(within(alert).getByRole("button", { name: "Coba lagi" }));
    await title("Kemampuan finansial");
  });
});

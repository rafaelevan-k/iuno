import { CONSENT_DOCUMENT_VERSIONS } from "@iuno/domain/profile";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { leaveFor } from "@/lib/auth/leave";
import { readLegalDocuments, type LegalDocuments } from "@/lib/legal-documents";
import { authHandlers } from "@/test/auth-handlers";
import { expectNoAxeViolations } from "@/test/axe";
import { scenarios } from "@/test/handlers";
import { COMPLETE_PROFILE, onboardingHandlers } from "@/test/onboarding-handlers";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { Onboarding } from "./onboarding";

vi.mock("@/lib/auth/leave");

const documents: LegalDocuments = await readLegalDocuments();
const AGREED = ["privacy_notice", "disclaimer"] as const;

beforeEach(() => window.history.replaceState(null, "", "/onboarding"));

function open(initial: Parameters<typeof onboardingHandlers>[0] = {}, shown = documents) {
  const api = onboardingHandlers(initial);
  server.use(...api.handlers);
  return { user: userEvent.setup(), state: api.state, ...renderPage(<Onboarding documents={shown} />, { landmark: false }) };
}

const privacy = () => screen.findByRole("checkbox", { name: /menyetujui pemrosesan data/ });
const disclaimer = () => screen.findByRole("checkbox", { name: /memahami batasan Iuno/ });
const ai = () => screen.findByRole("checkbox", { name: /pemrosesan oleh Contoh AI/ });
const save = () => screen.getByRole("button", { name: "Simpan dan lanjutkan" });
const stepButton = (name: RegExp) => within(screen.getByRole("navigation", { name: "Langkah onboarding" })).getByRole("button", { name });
const isOnStep = (number: number) => waitFor(() => expect(screen.getByText(`Langkah ${number} dari 6`)).toBeInTheDocument());

describe("the consent step", () => {
  it("shows both texts and ticks nothing in advance", async () => {
    const { container } = open();
    expect(await screen.findByRole("region", { name: "Isi Pemberitahuan privasi" })).toHaveTextContent("Pihak lain yang memproses data");
    expect(screen.getByRole("region", { name: "Isi Batasan Iuno" })).toHaveTextContent("bukan penasihat investasi, manajer investasi, atau broker");
    for (const box of [await privacy(), await disclaimer(), await ai()]) expect(box).not.toBeChecked();
    expect(container.querySelectorAll("input:not([type=checkbox])")).toHaveLength(0);
    await expectNoAxeViolations(container);
  });

  it.each([
    ["neither", [], privacy],
    ["only the privacy notice", [privacy], disclaimer],
    ["only the disclaimer", [disclaimer], privacy],
    ["only AI", [ai], privacy],
  ])("does not continue with %s agreed", async (_name, agreed, firstMissing) => {
    const { user, state } = open();
    await privacy();
    for (const box of agreed) await user.click(await box());
    await user.click(save());

    const missing = await firstMissing();
    await waitFor(() => expect(missing).toBeInvalid());
    expect(missing).toHaveFocus();
    expect(missing).toHaveAccessibleDescription(/^Setujui .* untuk melanjutkan\.$/);
    expect(state.recorded).toEqual([]);
    expect(screen.getByText("Langkah 1 dari 6")).toBeInTheDocument();
  });

  it("records both texts and continues, without AI", async () => {
    const { user, state } = open();
    await user.click(await privacy());
    await user.click(await disclaimer());
    await user.click(save());

    await isOnStep(2);
    expect(state.recorded).toEqual(AGREED.map((type) => ({ type, granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS[type] })));
    expect(state.step).toBe("baseline");
  });

  it("records AI separately, for one provider", async () => {
    const { user, state } = open();
    for (const box of [privacy, disclaimer, ai]) await user.click(await box());
    await user.click(save());
    await isOnStep(2);
    expect(state.recorded.at(-1)).toEqual({ type: "ai_processing", provider: "contoh-ai", granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS.ai_processing });
  });

  it("shows what was agreed to, and withdraws AI when its box is cleared", async () => {
    const { user, state } = open({ consents: [...AGREED, "ai_processing"], step: "consent" });
    // 20:00 UTC on the 21st is already the 22nd in Jakarta.
    for (const type of AGREED) expect(await screen.findByText(new RegExp(`^Kamu sudah menyetujui versi ${CONSENT_DOCUMENT_VERSIONS[type]} pada 22 Des(ember)? 2026\\.$`))).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect(await ai()).toBeChecked();

    await user.click(await ai());
    await user.click(save());
    await isOnStep(2);
    expect(state.recorded).toEqual([{ type: "ai_processing", provider: "contoh-ai", granted: false }]);
  });

  it("warns about a provider that may use the data for something else", async () => {
    open({ aiNotice: "Penyedia ini boleh memakai datamu untuk mengembangkan produknya." });
    await ai();
    expect(within(screen.getByRole("region", { name: /Penjelasan dari AI/ })).getByText("Penyedia ini boleh memakai datamu untuk mengembangkan produknya.")).toBeVisible();
  });

  it("asks again when Iuno uses another provider", async () => {
    const { user, state } = open({ consents: [...AGREED, "ai_processing"], consentsFor: "yang-lama", step: "consent" });
    expect(await ai()).not.toBeChecked();
    await user.click(await ai());
    await user.click(save());
    await isOnStep(2);
    expect(state.recorded).toEqual([{ type: "ai_processing", provider: "contoh-ai", granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS.ai_processing }]);
  });

  it("continues where it stopped when one of the texts could not be saved", async () => {
    const { user, state, queryClient } = open();
    await user.click(await privacy());
    await user.click(await disclaimer());
    let failed = false;
    server.use(http.post("*/v1/consents", async ({ request }) => {
      const { type } = await request.clone().json() as { type: string };
      if (type !== "disclaimer" || failed) return undefined;
      failed = true;
      return HttpResponse.error();
    }));
    await user.click(save());

    expect(await screen.findByRole("alert")).toHaveTextContent("belum dapat dijangkau");
    expect(await screen.findByText(new RegExp(`^Kamu sudah menyetujui versi ${CONSENT_DOCUMENT_VERSIONS.privacy_notice}`))).toBeInTheDocument();
    expect(await disclaimer()).toBeChecked();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));

    await user.click(save());
    await isOnStep(2);
    expect(state.recorded.map(({ type }) => type)).toEqual(AGREED);
  });

  it.each(AGREED)("does not record consent when the page shows another version of the %s", async (type) => {
    open({}, { ...documents, [type]: { ...documents[type], version: "0" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Teks persetujuan sudah diperbarui");
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Simpan dan lanjutkan" })).toBeNull();
  });

  it("asks again for a changed text, then returns to the step before it", async () => {
    const { user, state } = open({ consents: ["privacy_notice"], outdated: ["disclaimer"], profile: { financial_baseline: true, risk_assessment: true }, step: "goals" });
    expect(await disclaimer()).not.toBeChecked();
    await user.click(await disclaimer());
    await user.click(save());
    await isOnStep(4);
    expect(state.recorded).toHaveLength(1);
    expect(state.step).toBe("goals");
  });
});

describe("moving between steps", () => {
  it("returns to the last step after a reload", async () => {
    const { user, state, unmount } = open();
    await user.click(await privacy());
    await user.click(await disclaimer());
    await user.click(save());
    await isOnStep(2);

    unmount();
    renderPage(<Onboarding documents={documents} />, { landmark: false });
    await isOnStep(2);
    expect(state.step).toBe("baseline");
  });

  it("locks what comes after the first unfinished step", async () => {
    open({ consents: [...AGREED], step: "baseline" });
    await isOnStep(2);
    expect(stepButton(/Persetujuan, selesai$/)).toBeEnabled();
    expect(stepButton(/Keuangan$/)).toHaveAttribute("aria-current", "step");
    for (const name of [/Risiko, terkunci$/, /Tujuan, terkunci$/, /Portofolio, terkunci$/, /Konfirmasi, terkunci$/]) expect(stepButton(name)).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Lanjutkan" })).toBeNull();
  });

  it("moves the focus to the title, announces the step, and saves it", async () => {
    const { user, state } = open({ consents: [...AGREED], profile: COMPLETE_PROFILE, step: "goals" });
    await isOnStep(4);
    expect(document.body).toHaveFocus();
    const announcer = screen.getByText("Langkah 4 dari 6");
    expect(announcer).toHaveAttribute("role", "status");

    await user.click(await screen.findByRole("button", { name: "Lanjutkan" }));
    await isOnStep(5);
    expect(screen.getByRole("heading", { level: 1, name: "Catat investasi yang sudah ada." })).toHaveFocus();
    expect(announcer).toHaveTextContent("Langkah 5 dari 6");
    expect(state.step).toBe("portfolio");

    await user.click(screen.getByRole("button", { name: "Kembali" }));
    await isOnStep(4);
    await user.click(stepButton(/Persetujuan, selesai$/));
    await isOnStep(1);
    expect(state.step).toBe("consent");
  });

  it("stays on the step and explains when it cannot be saved", async () => {
    const { user } = open({ consents: [...AGREED], profile: COMPLETE_PROFILE, step: "goals" });
    await isOnStep(4);
    server.use(http.patch("*/v1/onboarding", () => HttpResponse.error()));
    await user.click(await screen.findByRole("button", { name: "Lanjutkan" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("belum dapat dijangkau");
    expect(screen.getByText("Langkah 4 dari 6")).toBeInTheDocument();
  });

  it("does not switch steps when another tab does", async () => {
    const { state, queryClient } = open({ consents: [...AGREED], profile: COMPLETE_PROFILE, step: "goals" });
    await isOnStep(4);
    state.step = "consent";
    await queryClient.invalidateQueries();
    await new Promise((resolve) => setTimeout(resolve, 100)); // Until the page has drawn the answer.
    expect(screen.getByText("Langkah 4 dari 6")).toBeInTheDocument();

    // Unless the step itself is no longer allowed.
    state.consents = [];
    await queryClient.invalidateQueries();
    await isOnStep(1);
  });
});

describe("the page", () => {
  it("opens the dashboard for someone who has finished", async () => {
    open({ consents: [...AGREED], profile: COMPLETE_PROFILE, step: "confirmation", completed: true });
    await waitFor(() => expect(window.location.pathname).toBe("/dashboard"));
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("lets someone who finished agree to a changed text first", async () => {
    const { user } = open({ consents: ["disclaimer"], outdated: ["privacy_notice"], profile: COMPLETE_PROFILE, step: "confirmation", completed: true });
    await user.click(await privacy());
    expect(window.location.pathname).toBe("/onboarding");
    await user.click(save());
    await waitFor(() => expect(window.location.pathname).toBe("/dashboard"));
  });

  it("recovers when the API answers again", async () => {
    const user = userEvent.setup();
    server.use(...scenarios.offline());
    renderPage(<Onboarding documents={documents} />, { landmark: false });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Onboarding belum dapat dimuat");
    server.use(...onboardingHandlers().handlers);
    await user.click(within(alert).getByRole("button", { name: "Coba lagi" }));
    expect(await privacy()).toBeInTheDocument();
  });

  it("can be left by signing out, for someone who does not agree", async () => {
    const auth = authHandlers({ signedIn: true });
    const { user } = open();
    server.use(...auth.handlers);
    await user.click(await screen.findByRole("button", { name: "Keluar" }));
    await waitFor(() => expect(leaveFor).toHaveBeenCalledWith("/login"));
    expect(auth.state.signedIn).toBe(false);
  });
});

describe("the risk profile step", () => {
  const atRiskProfile = { consents: [...AGREED], profile: { financial_baseline: true }, step: "risk_profile" } as const;

  it("shows the result first, then opens the goals", async () => {
    const { user, state } = open({ ...atRiskProfile, consents: [...AGREED] });
    const answer = async () => { for (const group of await screen.findAllByRole("radiogroup")) await user.click(within(group).getAllByRole("radio")[1] ?? group); };
    for (let section = 1; section < 5; section += 1) {
      await answer();
      await user.click(screen.getByRole("button", { name: "Berikutnya" }));
    }
    await answer();
    await user.click(screen.getByRole("button", { name: "Lihat hasil" }));
    await screen.findByRole("heading", { name: "Batas risikomu" });
    expect(screen.getByText("Langkah 3 dari 6")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Lanjutkan" }));
    await isOnStep(4);
    expect(state.step).toBe("goals");
    expect(state.risk.assessments).toHaveLength(1);
  });

  it("keeps the answers while looking at another step", async () => {
    const { user, state } = open({ ...atRiskProfile, consents: [...AGREED] });
    await user.click(await screen.findByRole("radio", { name: "Stabil setiap bulan" }));
    await user.click(screen.getByRole("button", { name: "Kembali" }));
    await isOnStep(2);
    await user.click(stepButton(/Risiko/));
    await isOnStep(3);
    expect(await screen.findByRole("radio", { name: "Stabil setiap bulan" })).toBeChecked();
    expect(state.risk.assessments).toEqual([]);
  });
});

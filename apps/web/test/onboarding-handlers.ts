import {
  ConsentListSchema,
  CreateFinancialBaselineSchema,
  FinancialBaselinePageSchema,
  FinancialBaselineSchema,
  OnboardingSchema,
  PROBLEM_CODES,
  RecordConsentSchema,
  UpdateOnboardingSchema,
  type ConsentList,
  type CreateFinancialBaseline,
  type FinancialBaseline,
  type Goal,
  type Onboarding,
  type RecordConsent,
  type RiskAssessment,
} from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import {
  CONSENT_DOCUMENT_VERSIONS,
  consentStatusOf,
  defaultEmergencyFundTarget,
  findConsent,
  findMissingProfileFields,
  isAiConsent,
  isOnboardingStepOpen,
  missingPrerequisite,
  ONBOARDING_STEPS,
  resumeOnboardingAt,
  withdrawnTogether,
  type ConsentRecord,
  type ConsentType,
  type OnboardingStep,
} from "@iuno/domain/profile";
import { http, HttpResponse, type HttpHandler } from "msw";
import { baseline as savedBaseline, fixture } from "./fixtures";
import { goalHandlers, makeGoal } from "./goal-handlers";
import { invalid, pageOf, problem, readMutation } from "./problems";
import { answerAll, assess, riskProfileHandlers } from "./risk-profile-handlers";

type Profile = Record<"financial_baseline" | "risk_assessment" | "active_goal", boolean>;

export const COMPLETE_PROFILE: Profile = { financial_baseline: true, risk_assessment: true, active_goal: true };

type InitialState = {
  consents?: ConsentType[];
  /** Consents to a text that no longer applies. */
  outdated?: ConsentType[];
  profile?: Partial<Profile>;
  /** The baseline on record, when it matters what is in it. */
  baseline?: FinancialBaseline;
  /** The versions before it, newest first. */
  earlierBaselines?: FinancialBaseline[];
  /** The risk assessment on record, when it matters what is in it. */
  assessment?: RiskAssessment;
  /** The goals on record, when it matters what is in them. */
  goals?: Goal[];
  /** Who the AI consents were given for, when Iuno uses another provider by now. */
  consentsFor?: string;
  /** What to know before agreeing to the provider in use. */
  aiNotice?: string;
  /** The saved step; leave it out for someone who never started. */
  step?: OnboardingStep;
  completed?: boolean;
};

const recordedAt = "2026-12-21T20:00:00.000Z";
/** Not a real one: pages have to show whichever the API names. */
const aiProvider = { id: "contoh-ai", name: "Contoh AI" };
const record = (type: ConsentType, documentVersion: string, provider = aiProvider.id): ConsentRecord => ({ type, provider: isAiConsent(type) ? provider : null, granted: true, documentVersion });

/** The onboarding as the API runs it, with the same rules from `@iuno/domain`. `state` shows what the page did. */
export function onboardingHandlers({ consents = [], consentsFor, aiNotice, outdated = [], profile = {}, baseline, earlierBaselines = [], assessment, goals, step, completed = false }: InitialState = {}) {
  const risk = riskProfileHandlers(assessment ?? (profile.risk_assessment ? assess(answerAll(1)) : null));
  const goal = goalHandlers(goals ?? (profile.active_goal ? [makeGoal()] : []), () => risk.state.assessment?.maxInstrumentRiskLevel ?? 7);
  const state = {
    consents: [...consents.map((type) => record(type, CONSENT_DOCUMENT_VERSIONS[type], consentsFor)), ...outdated.map((type) => record(type, "0"))],
    risk: risk.state,
    goal: goal.state,
    baseline: baseline ?? (profile.financial_baseline ? savedBaseline : null),
    earlierBaselines,
    /** Every baseline that was added, in order. */
    baselines: [] as CreateFinancialBaseline[],
    step,
    version: step === undefined ? 0 : 1,
    completed,
    /** Every consent that was sent, in order. */
    recorded: [] as RecordConsent[],
  };

  const isGranted = (type: ConsentType) => consentStatusOf(findConsent(state.consents, type, null)) === "granted";
  const missing = () => findMissingProfileFields({ financial_baseline: state.baseline !== null, risk_assessment: risk.state.assessment !== null, active_goal: goal.state.goals.some(({ status }) => status === "active"), privacy_notice: isGranted("privacy_notice"), disclaimer: isGranted("disclaimer") });

  function consentList(): ConsentList {
    const toItem = (type: ConsentType, entry: ConsentRecord | undefined) =>
      ({ type, provider: entry?.provider ?? null, status: consentStatusOf(entry), documentVersion: entry?.documentVersion ?? null, recordedAt: entry ? recordedAt : null });
    return fixture(ConsentListSchema, {
      documentVersions: CONSENT_DOCUMENT_VERSIONS,
      aiProvider: { ...aiProvider, notice: aiNotice ?? null },
      items: [
        toItem("privacy_notice", findConsent(state.consents, "privacy_notice", null)),
        toItem("disclaimer", findConsent(state.consents, "disclaimer", null)),
        ...state.consents.filter(({ type }) => isAiConsent(type)).map((entry) => toItem(entry.type, entry)),
      ],
    });
  }

  function onboarding(): Onboarding {
    const fields = missing();
    const isDone = (id: OnboardingStep) => id === "confirmation" ? state.completed : id !== "portfolio" && !fields.some((field) => field.step === id);
    return fixture(OnboardingSchema, {
      version: state.version,
      status: state.completed ? "completed" : "in_progress",
      currentStep: resumeOnboardingAt(state.step, fields),
      steps: ONBOARDING_STEPS.map((id) => ({ id, optional: id === "portfolio", status: !isOnboardingStepOpen(id, fields) ? "locked" : isDone(id) ? "done" : "open" })),
      missing: fields.map((field) => ({ ...field, message: `Belum ada: ${field.field}.` })),
      completedAt: state.completed ? recordedAt : null,
    });
  }

  const handlers: HttpHandler[] = [
    ...risk.handlers,
    ...goal.handlers,
    http.get("*/v1/consents", () => HttpResponse.json(consentList())),
    http.post("*/v1/consents", async ({ request }) => {
      const input = await readMutation(request, RecordConsentSchema);
      if (input instanceof Response) return input;
      const provider = input.provider ?? null;
      if (input.granted && (input.documentVersion !== CONSENT_DOCUMENT_VERSIONS[input.type] || missingPrerequisite(state.consents, input.type, provider))) {
        return invalid(request, [{ path: ["body", "type"], code: "custom", message: "Setujui pemberitahuan privasi lebih dulu." }]);
      }
      state.recorded.push(input);
      const ended = input.granted ? [] : withdrawnTogether(state.consents, input.type, provider);
      state.consents = state.consents.map((entry) => ended.includes(entry) ? { ...entry, granted: false } : entry);
      state.consents = state.consents.filter((entry) => entry.type !== input.type || entry.provider !== provider);
      state.consents.push({ type: input.type, provider, granted: input.granted, documentVersion: input.granted ? input.documentVersion : CONSENT_DOCUMENT_VERSIONS[input.type] });
      return HttpResponse.json(consentList());
    }),
    http.get("*/v1/profile/financial-baselines/current", ({ request }) => state.baseline === null
      ? problem(request, 404, PROBLEM_CODES.resourceNotFound, "Kondisi keuangan belum diisi.")
      : HttpResponse.json(state.baseline)),
    http.get("*/v1/profile/financial-baselines", ({ request }) => HttpResponse.json(fixture(FinancialBaselinePageSchema, pageOf(request, state.baseline === null ? [] : [state.baseline, ...state.earlierBaselines])))),
    // Stores what the page sends. The rules about dates are the API's and are tested there.
    http.post("*/v1/profile/financial-baselines", async ({ request }) => {
      const input = await readMutation(request, CreateFinancialBaselineSchema);
      if (input instanceof Response) return input;
      const version = state.baseline?.version ?? 0;
      if (request.headers.get("If-Match") !== `"${version}"`) return problem(request, 412, PROBLEM_CODES.preconditionFailed, "Data ini sudah diubah dari tempat lain.");
      state.baselines.push(input);
      if (state.baseline !== null) state.earlierBaselines = [{ ...state.baseline, effectiveTo: recordedAt }, ...state.earlierBaselines];
      state.baseline = fixture(FinancialBaselineSchema, {
        ...savedBaseline,
        ...input,
        id: crypto.randomUUID(),
        version: version + 1,
        emergencyFundTarget: input.emergencyFundTarget ?? formatDecimal(defaultEmergencyFundTarget(parseDecimal(input.monthlyExpenses, 2)), 2),
        emergencyFundTargetIsDefault: input.emergencyFundTarget === undefined,
        effectiveFrom: input.effectiveFrom ?? recordedAt,
      });
      return HttpResponse.json(state.baseline, { status: 201 });
    }),
    http.get("*/v1/onboarding", () => HttpResponse.json(onboarding())),
    http.patch("*/v1/onboarding", async ({ request }) => {
      const input = await readMutation(request, UpdateOnboardingSchema);
      if (input instanceof Response) return input;
      if (input.currentStep && !isOnboardingStepOpen(input.currentStep, missing())) return problem(request, 400, PROBLEM_CODES.validationError, "Selesaikan langkah sebelumnya lebih dulu.");
      state.step = input.currentStep ?? state.step;
      state.completed ||= input.completed === true;
      state.version += 1;
      return HttpResponse.json(onboarding());
    }),
  ];
  return { state, handlers };
}

import { PROBLEM_CODES, type Onboarding, type UpdateOnboarding } from "@iuno/contracts";
import type {
  ConsentRepository,
  FinancialProfileRepository,
  GoalRepository,
  OnboardingProgressRow,
  OnboardingRepository,
  PortfolioRepository,
  RiskAssessmentRepository,
} from "@iuno/db";
import {
  consentStatusOf,
  findConsent,
  findMissingProfileFields,
  isOnboardingStepOpen,
  ONBOARDING_STEPS,
  resumeOnboardingAt,
  type MissingProfileField,
  type OnboardingStep,
} from "@iuno/domain/profile";

import { ApiError } from "../http/errors.js";
import { assertIfMatch } from "../http/etag.js";
import type { MutationContext } from "../http/idempotency.js";
import { listLatestConsents } from "./consents.js";

export const MISSING_MESSAGES: Record<MissingProfileField["field"], string> = {
  privacy_notice: "Pemberitahuan privasi versi terbaru belum disetujui.",
  disclaimer: "Batasan Iuno versi terbaru belum disetujui.",
  financial_baseline: "Kondisi keuangan belum diisi.",
  risk_assessment: "Profil risiko belum dinilai.",
  active_goal: "Belum ada tujuan yang aktif.",
};

type Sources = {
  onboarding: OnboardingRepository;
  consents: ConsentRepository;
  financialProfiles: FinancialProfileRepository;
  riskAssessments: RiskAssessmentRepository;
  goals: GoalRepository;
  portfolio: PortfolioRepository;
};

const stepOf = (row: OnboardingProgressRow | undefined) => row?.currentStep as OnboardingStep | undefined;

export class OnboardingService {
  constructor(private readonly sources: Sources) {}

  async get(): Promise<Onboarding> {
    const [progress, missing] = await Promise.all([this.sources.onboarding.get(), this.findMissingFields()]);
    return this.toOnboarding(progress, missing);
  }

  async update(input: UpdateOnboarding, context: MutationContext): Promise<Onboarding> {
    const missing = await this.findMissingFields();
    const updated = await this.sources.onboarding.withOnboardingTransaction(context, async (onboarding) => {
      const progress = await onboarding.get();
      assertIfMatch(context.ifMatch, progress ?? { version: 0 });

      if (input.currentStep !== undefined && !isOnboardingStepOpen(input.currentStep, missing)) {
        throw new ApiError(
          PROBLEM_CODES.validationError,
          "Selesaikan langkah sebelumnya lebih dulu.",
          toIssues("currentStep", missing.filter((field) => !isOnboardingStepOpen(input.currentStep ?? field.step, [field]))),
        );
      }
      if (input.completed === true && missing.length > 0) {
        throw new ApiError(PROBLEM_CODES.validationError, "Onboarding belum lengkap.", toIssues("completed", missing));
      }

      const completed = input.completed === true;
      const currentStep = input.currentStep ?? (completed ? "confirmation" : resumeOnboardingAt(stepOf(progress), missing));
      const isUnchanged = progress?.currentStep === currentStep && (!completed || progress.completedAt !== null);
      return isUnchanged ? progress : onboarding.save({ currentStep, completed });
    });
    return this.toOnboarding(updated, missing);
  }

  /** What a recommendation with an amount still needs; empty when it may run. */
  async findMissingFields(): Promise<MissingProfileField[]> {
    const { consents, financialProfiles, riskAssessments, goals } = this.sources;
    const [latest, baseline, assessment, activeGoals] = await Promise.all([
      listLatestConsents(consents),
      financialProfiles.getLatest(),
      riskAssessments.getLatest(),
      goals.list({ status: "active", limit: 1 }),
    ]);
    const isGranted = (type: "privacy_notice" | "disclaimer") =>
      consentStatusOf(findConsent(latest, type, null)) === "granted";
    return findMissingProfileFields({
      privacy_notice: isGranted("privacy_notice"),
      disclaimer: isGranted("disclaimer"),
      financial_baseline: baseline !== undefined,
      risk_assessment: assessment !== undefined,
      active_goal: activeGoals.length > 0,
    });
  }

  private async toOnboarding(progress: OnboardingProgressRow | undefined, missing: MissingProfileField[]): Promise<Onboarding> {
    const hasTransactions = (await this.sources.portfolio.listTransactions({ status: "active", limit: 1 })).length > 0;
    const completedAt = progress?.completedAt ?? null;
    const isDone = (step: OnboardingStep) => {
      if (step === "portfolio") return hasTransactions;
      if (step === "confirmation") return completedAt !== null;
      return !missing.some((field) => field.step === step);
    };
    return {
      version: progress?.version ?? 0,
      status: completedAt === null ? "in_progress" : "completed",
      currentStep: resumeOnboardingAt(stepOf(progress), missing),
      steps: ONBOARDING_STEPS.map((step) => ({
        id: step,
        optional: step === "portfolio",
        status: !isOnboardingStepOpen(step, missing) ? "locked" : isDone(step) ? "done" : "open",
      })),
      missing: missing.map(({ field, step }) => ({ field, step, message: MISSING_MESSAGES[field] })),
      completedAt: completedAt?.toISOString() ?? null,
    };
  }
}

function toIssues(field: "currentStep" | "completed", missing: MissingProfileField[]) {
  return missing.map((entry) => ({ path: ["body", field], code: entry.field, message: MISSING_MESSAGES[entry.field] }));
}

export type OnboardingOperations = Pick<OnboardingService, "get" | "update" | "findMissingFields">;

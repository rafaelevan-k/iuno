export const ONBOARDING_STEPS = ["consent", "baseline", "risk_profile", "goals", "portfolio", "confirmation"] as const;

export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/** What a recommendation with an amount needs, and the step that provides it. */
const REQUIRED_PROFILE_FIELDS = [
  { field: "privacy_notice", step: "consent" },
  { field: "disclaimer", step: "consent" },
  { field: "financial_baseline", step: "baseline" },
  { field: "risk_assessment", step: "risk_profile" },
  { field: "active_goal", step: "goals" },
] as const satisfies readonly { field: string; step: OnboardingStep }[];

export type MissingProfileField = (typeof REQUIRED_PROFILE_FIELDS)[number];

/** Which of the required fields the user has. */
export type ProfileState = Record<MissingProfileField["field"], boolean>;

/** A recommendation may only name an amount when this returns nothing. */
export function findMissingProfileFields(state: ProfileState): MissingProfileField[] {
  return REQUIRED_PROFILE_FIELDS.filter(({ field }) => !state[field]);
}

/** Steps open one after another; the portfolio can be left empty. */
export function isOnboardingStepOpen(step: OnboardingStep, missing: readonly MissingProfileField[]): boolean {
  return missing.every((field) => ONBOARDING_STEPS.indexOf(field.step) >= ONBOARDING_STEPS.indexOf(step));
}

/** Where to continue: the last step, or the first one that is no longer done. */
export function resumeOnboardingAt(
  lastStep: OnboardingStep | undefined,
  missing: readonly MissingProfileField[],
): OnboardingStep {
  const step = lastStep ?? "consent";
  return isOnboardingStepOpen(step, missing) ? step : missing[0]?.step ?? step;
}

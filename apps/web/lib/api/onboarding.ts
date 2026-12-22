import {
  ConsentListSchema,
  OnboardingSchema,
  type Onboarding,
  type RecordConsent,
  type UpdateOnboarding,
} from "@iuno/contracts";
import { apiRequest, mutationHeaders } from "./client";

export type OnboardingStep = Onboarding["currentStep"];

export const getOnboarding = () => apiRequest("/v1/onboarding", OnboardingSchema);

export const getConsents = () => apiRequest("/v1/consents", ConsentListSchema);

/*
 * Both changes below set a state, so sending one again with a new key is safe.
 */
export const updateOnboarding = (change: UpdateOnboarding) =>
  apiRequest("/v1/onboarding", OnboardingSchema, { method: "PATCH", headers: mutationHeaders(crypto.randomUUID()), body: JSON.stringify(change) });

export const recordConsent = (consent: RecordConsent) =>
  apiRequest("/v1/consents", ConsentListSchema, { method: "POST", headers: mutationHeaders(crypto.randomUUID()), body: JSON.stringify(consent) });

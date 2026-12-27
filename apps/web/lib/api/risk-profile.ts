import { RiskAssessmentPageSchema, RiskAssessmentSchema, RiskQuestionnaireSchema, type CreateRiskAssessment } from "@iuno/contracts";
import { apiRequest, mutationHeaders, nullWhenMissing, pagePath } from "./client";

const ASSESSMENTS = "/v1/risk-assessments";

export const getRiskQuestionnaire = () => apiRequest(`${ASSESSMENTS}/questionnaire`, RiskQuestionnaireSchema);

/** `null` until the first one is recorded. */
export const getRiskAssessment = () => nullWhenMissing(apiRequest(`${ASSESSMENTS}/current`, RiskAssessmentSchema));

/** Every version, the newest first. */
export const getRiskAssessments = (page: { cursor?: string | undefined; limit: number }) => apiRequest(pagePath(ASSESSMENTS, page), RiskAssessmentPageSchema);

/** Adds a version after `version`, which is 0 for the first one. */
export const createRiskAssessment = (input: CreateRiskAssessment, version: number, idempotencyKey: string) =>
  apiRequest(ASSESSMENTS, RiskAssessmentSchema, { method: "POST", headers: mutationHeaders(idempotencyKey, version), body: JSON.stringify(input) });

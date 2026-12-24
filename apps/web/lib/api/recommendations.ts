import { RecommendationDecisionListSchema, RecommendationDecisionSchema, RecommendationJobSchema, RecommendationPageSchema, RecommendationSchema, type CreateRecommendationRequest, type RecommendationQuery, type RecordDecision } from "@iuno/contracts";
import { apiRequest, mutationHeaders } from "./client";

export const requestRecommendation = (input: CreateRecommendationRequest, idempotencyKey: string) =>
  apiRequest("/v1/recommendation-requests", RecommendationJobSchema, { method: "POST", headers: mutationHeaders(idempotencyKey), body: JSON.stringify(input) });

export const getRecommendationJob = (id: string) => apiRequest(`/v1/recommendation-jobs/${id}`, RecommendationJobSchema);

const changeJob = (change: "cancel" | "retry") => (id: string, idempotencyKey: string) =>
  apiRequest(`/v1/recommendation-jobs/${id}/${change}`, RecommendationJobSchema, { method: "POST", headers: mutationHeaders(idempotencyKey) });

export const cancelRecommendationJob = changeJob("cancel");
/** Answers with a new job; the old one stays as it is. */
export const retryRecommendationJob = changeJob("retry");

export function getRecommendationPage({ action, limit, cursor }: Partial<RecommendationQuery>) {
  const query = new URLSearchParams(Object.entries({ action, limit: limit?.toString(), cursor }).filter((entry): entry is [string, string] => entry[1] !== undefined));
  return apiRequest(`/v1/recommendations?${query}`, RecommendationPageSchema);
}

export const getRecommendation = (id: string) => apiRequest(`/v1/recommendations/${id}`, RecommendationSchema);

/** Newest first. */
export const getDecisions = async (id: string) => (await apiRequest(`/v1/recommendations/${id}/decisions`, RecommendationDecisionListSchema)).items;

export const recordDecision = (id: string, input: RecordDecision, idempotencyKey: string) =>
  apiRequest(`/v1/recommendations/${id}/decision`, RecommendationDecisionSchema, { method: "POST", headers: mutationHeaders(idempotencyKey), body: JSON.stringify(input) });

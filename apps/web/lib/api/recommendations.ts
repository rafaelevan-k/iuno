import { RecommendationJobSchema, RecommendationSchema, type CreateRecommendationRequest } from "@iuno/contracts";
import { apiRequest, mutationHeaders } from "./client";

export const requestRecommendation = (input: CreateRecommendationRequest, idempotencyKey: string) =>
  apiRequest("/v1/recommendation-requests", RecommendationJobSchema, { method: "POST", headers: mutationHeaders(idempotencyKey), body: JSON.stringify(input) });

export const getRecommendationJob = (id: string) => apiRequest(`/v1/recommendation-jobs/${id}`, RecommendationJobSchema);

const changeJob = (change: "cancel" | "retry") => (id: string, idempotencyKey: string) =>
  apiRequest(`/v1/recommendation-jobs/${id}/${change}`, RecommendationJobSchema, { method: "POST", headers: mutationHeaders(idempotencyKey) });

export const cancelRecommendationJob = changeJob("cancel");
/** Answers with a new job; the old one stays as it is. */
export const retryRecommendationJob = changeJob("retry");

export const getRecommendation = (id: string) => apiRequest(`/v1/recommendations/${id}`, RecommendationSchema);

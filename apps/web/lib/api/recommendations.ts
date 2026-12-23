import { RecommendationJobSchema, type CreateRecommendationRequest } from "@iuno/contracts";
import { apiRequest, mutationHeaders } from "./client";

export const requestRecommendation = (input: CreateRecommendationRequest, idempotencyKey: string) =>
  apiRequest("/v1/recommendation-requests", RecommendationJobSchema, { method: "POST", headers: mutationHeaders(idempotencyKey), body: JSON.stringify(input) });

export const getRecommendationJob = (id: string) => apiRequest(`/v1/recommendation-jobs/${id}`, RecommendationJobSchema);

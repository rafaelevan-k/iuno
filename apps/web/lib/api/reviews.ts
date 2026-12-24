import { DecisionQualitySchema, OutcomeReviewPageSchema, OutcomeReviewReceiptSchema, OutcomeReviewSchema, type CompleteOutcomeReview, type OutcomeReview, type OutcomeReviewQuery, type PostponeOutcomeReview } from "@iuno/contracts";
import { apiRequest, mutationHeaders } from "./client";

const REVIEWS = "/v1/outcome-reviews";
type VersionedReview = Pick<OutcomeReview, "id" | "version">;

/** What is due first comes first; of what is completed, the last one. */
export function getReviewPage({ status, limit, cursor }: Partial<OutcomeReviewQuery>) {
  const query = new URLSearchParams(Object.entries({ status, limit: limit?.toString(), cursor }).filter((entry): entry is [string, string] => entry[1] !== undefined));
  return apiRequest(`${REVIEWS}?${query}`, OutcomeReviewPageSchema);
}
export const getReview = (id: string) => apiRequest(`${REVIEWS}/${id}`, OutcomeReviewSchema);
export const getDecisionQuality = () => apiRequest(`${REVIEWS}/summary`, DecisionQualitySchema);

// Changes answer with the version only: the API keeps its answers for a day, and must not keep the text readable.
export const completeReview = ({ id, version }: VersionedReview, input: CompleteOutcomeReview, idempotencyKey: string) =>
  apiRequest(`${REVIEWS}/${id}/completion`, OutcomeReviewReceiptSchema, { method: "PUT", headers: mutationHeaders(idempotencyKey, version), body: JSON.stringify(input) });

export const postponeReview = ({ id, version }: VersionedReview, input: PostponeOutcomeReview, idempotencyKey: string) =>
  apiRequest(`${REVIEWS}/${id}/due-date`, OutcomeReviewReceiptSchema, { method: "PUT", headers: mutationHeaders(idempotencyKey, version), body: JSON.stringify(input) });

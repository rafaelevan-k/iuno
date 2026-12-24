import {
  CompleteOutcomeReviewSchema,
  OutcomeReviewParamsSchema,
  OutcomeReviewQuerySchema,
  PostponeOutcomeReviewSchema,
  type CompleteOutcomeReview,
  type OutcomeReviewQuery,
  type OutcomeReviewReceipt,
  type PostponeOutcomeReview,
} from "@iuno/contracts";
import { Router } from "express";

import { etagOf } from "../../http/etag.js";
import { idempotentMutation } from "../../http/idempotency.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

type Params = { params: { reviewId: string } };

const answerWith = (receipt: OutcomeReviewReceipt) => ({ status: 200, headers: { ETag: etagOf(receipt) }, body: receipt });

/**
 * Mount behind `requireSession` and `provideUserServices`. Never let a mutation
 * answer with the review itself: `idempotentMutation` stores the answer.
 */
export function createOutcomeReviewRouter() {
  const router = Router();
  const params = OutcomeReviewParamsSchema;

  router.get("/outcome-reviews", validateRequest({ query: OutcomeReviewQuerySchema }), async (_request, response) => {
    const { query } = getValidatedRequest<{ query: OutcomeReviewQuery }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).outcomeReviews.list(query));
  });

  // Before the route with an ID, which would take this for one.
  router.get("/outcome-reviews/summary", async (_request, response) => {
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).outcomeReviews.summarize());
  });

  router.get("/outcome-reviews/:reviewId", validateRequest({ params }), async (_request, response) => {
    const review = await getUserServices(response).outcomeReviews.get(getValidatedRequest<Params>(response).params.reviewId);
    response.status(200).set("Cache-Control", "no-store").set("ETag", etagOf(review)).json(review);
  });

  router.put("/outcome-reviews/:reviewId/completion", validateRequest({ params, body: CompleteOutcomeReviewSchema }), idempotentMutation(async (_request, response, context) => {
    const { params: { reviewId }, body } = getValidatedRequest<Params & { body: CompleteOutcomeReview }>(response);
    return answerWith(await getUserServices(response).outcomeReviews.complete(reviewId, body, context));
  }));

  router.put("/outcome-reviews/:reviewId/due-date", validateRequest({ params, body: PostponeOutcomeReviewSchema }), idempotentMutation(async (_request, response, context) => {
    const { params: { reviewId }, body } = getValidatedRequest<Params & { body: PostponeOutcomeReview }>(response);
    return answerWith(await getUserServices(response).outcomeReviews.postpone(reviewId, body, context));
  }));

  return router;
}

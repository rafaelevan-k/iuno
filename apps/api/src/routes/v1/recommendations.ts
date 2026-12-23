import {
  CreateRecommendationRequestSchema,
  RecommendationJobParamsSchema,
  RecommendationParamsSchema,
  RecommendationQuerySchema,
  type CreateRecommendationRequest,
  type RecommendationQuery,
} from "@iuno/contracts";
import { Router } from "express";

import { idempotentMutation } from "../../http/idempotency.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

/** Mount behind `requireSession` and `provideUserServices`. */
export function createRecommendationRouter() {
  const router = Router();

  router.post("/recommendation-requests", validateRequest({ body: CreateRecommendationRequestSchema }), idempotentMutation(async (_request, response, context) => {
    const { body } = getValidatedRequest<{ body: CreateRecommendationRequest }>(response);
    const job = await getUserServices(response).recommendations.request(body, context);
    return { status: 202, headers: { Location: `/v1/recommendation-jobs/${job.id}` }, body: job };
  }));

  router.get("/recommendation-jobs/:jobId", validateRequest({ params: RecommendationJobParamsSchema }), async (_request, response) => {
    const { params } = getValidatedRequest<{ params: { jobId: string } }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).recommendations.getJob(params.jobId));
  });

  router.get("/recommendations", validateRequest({ query: RecommendationQuerySchema }), async (_request, response) => {
    const { query } = getValidatedRequest<{ query: RecommendationQuery }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).recommendations.list(query));
  });

  router.get("/recommendations/:recommendationId", validateRequest({ params: RecommendationParamsSchema }), async (_request, response) => {
    const { params } = getValidatedRequest<{ params: { recommendationId: string } }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).recommendations.get(params.recommendationId));
  });

  return router;
}

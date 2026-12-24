import {
  CreateRecommendationRequestSchema,
  RecommendationJobParamsSchema,
  RecommendationParamsSchema,
  RecommendationQuerySchema,
  RecordDecisionSchema,
  type CreateRecommendationRequest,
  type RecommendationJob,
  type RecommendationJobEvent,
  type RecommendationQuery,
  type RecordDecision,
} from "@iuno/contracts";
import { Router, type RequestHandler } from "express";

import { EVENT_STREAM_DEFAULTS, readLastEventId, streamEvents, type EventStreamOptions } from "../../http/event-stream.js";
import { idempotentMutation } from "../../http/idempotency.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

const accepted = (job: RecommendationJob) => ({ status: 202, headers: { Location: `/v1/recommendation-jobs/${job.id}` }, body: job });
const isLast = ({ type }: RecommendationJobEvent) => type === "completed" || type === "failed" || type === "cancelled";

/** Mount behind `requireSession` and `provideUserServices`. */
export function createRecommendationRouter({ limitAi, eventStream = {} }: { limitAi: RequestHandler; eventStream?: Partial<EventStreamOptions> | undefined }) {
  const router = Router();

  router.post("/recommendation-requests", limitAi, validateRequest({ body: CreateRecommendationRequestSchema }), idempotentMutation(async (_request, response, context) => {
    const { body } = getValidatedRequest<{ body: CreateRecommendationRequest }>(response);
    return accepted(await getUserServices(response).recommendations.request(body, context));
  }));

  router.get("/recommendation-jobs/:jobId", validateRequest({ params: RecommendationJobParamsSchema }), async (_request, response) => {
    const { params } = getValidatedRequest<{ params: { jobId: string } }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).recommendations.getJob(params.jobId));
  });

  router.get("/recommendation-jobs/:jobId/events", validateRequest({ params: RecommendationJobParamsSchema }), async (request, response) => {
    const { params: { jobId } } = getValidatedRequest<{ params: { jobId: string } }>(response);
    const { recommendations } = getUserServices(response);
    const after = readLastEventId(request);
    const { events } = await recommendations.getJob(jobId);
    // This is how a browser learns that it should not connect again.
    if (events.some((event) => isLast(event) && event.sequence <= after)) {
      response.status(204).set("Cache-Control", "no-store").end();
      return;
    }
    await streamEvents(response, { after, read: (last) => recommendations.listJobEvents(jobId, last), isLast, options: { ...EVENT_STREAM_DEFAULTS, ...eventStream } });
  });

  router.post("/recommendation-jobs/:jobId/cancel", validateRequest({ params: RecommendationJobParamsSchema }), idempotentMutation(async (_request, response, context) => {
    const { params } = getValidatedRequest<{ params: { jobId: string } }>(response);
    return { status: 200, body: await getUserServices(response).recommendations.cancel(params.jobId, context) };
  }));

  router.post("/recommendation-jobs/:jobId/retry", limitAi, validateRequest({ params: RecommendationJobParamsSchema }), idempotentMutation(async (_request, response, context) => {
    const { params } = getValidatedRequest<{ params: { jobId: string } }>(response);
    return accepted(await getUserServices(response).recommendations.retry(params.jobId, context));
  }));

  router.get("/recommendations", validateRequest({ query: RecommendationQuerySchema }), async (_request, response) => {
    const { query } = getValidatedRequest<{ query: RecommendationQuery }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).recommendations.list(query));
  });

  router.get("/recommendations/:recommendationId", validateRequest({ params: RecommendationParamsSchema }), async (_request, response) => {
    const { params } = getValidatedRequest<{ params: { recommendationId: string } }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).recommendations.get(params.recommendationId));
  });

  router.get("/recommendations/:recommendationId/decisions", validateRequest({ params: RecommendationParamsSchema }), async (_request, response) => {
    const { params } = getValidatedRequest<{ params: { recommendationId: string } }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).decisions.list(params.recommendationId));
  });

  router.post("/recommendations/:recommendationId/decision", validateRequest({ params: RecommendationParamsSchema, body: RecordDecisionSchema }), idempotentMutation(async (_request, response, context) => {
    const { params, body } = getValidatedRequest<{ params: { recommendationId: string }; body: RecordDecision }>(response);
    return { status: 201, body: await getUserServices(response).decisions.record(params.recommendationId, body, context) };
  }));

  return router;
}

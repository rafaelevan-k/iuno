import {
  CreateGoalSchema,
  GoalListQuerySchema,
  GoalParamsSchema,
  GoalProjectionRequestSchema,
  ReplaceGoalSchema,
  type CreateGoal,
  type GoalListQuery,
  type GoalProjectionRequest,
  type ReplaceGoal,
} from "@iuno/contracts";
import { Router } from "express";

import { etagOf } from "../../http/etag.js";
import { idempotentMutation } from "../../http/idempotency.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

type Params = { params: { goalId: string } };

/** Mount behind `requireSession` and `provideUserServices`. */
export function createGoalRouter() {
  const router = Router();

  router.get("/goals", validateRequest({ query: GoalListQuerySchema }), async (_request, response) => {
    const { query } = getValidatedRequest<{ query: GoalListQuery }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).goals.list(query));
  });

  router.get("/goals/:goalId", validateRequest({ params: GoalParamsSchema }), async (_request, response) => {
    const { params } = getValidatedRequest<Params>(response);
    const goal = await getUserServices(response).goals.get(params.goalId);
    response.status(200).set("Cache-Control", "no-store").set("ETag", etagOf(goal)).json(goal);
  });

  router.post(
    "/goals",
    validateRequest({ body: CreateGoalSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { body } = getValidatedRequest<{ body: CreateGoal }>(response);
      const goal = await getUserServices(response).goals.create(body, context);
      return { status: 201, headers: { ETag: etagOf(goal), Location: `/v1/goals/${goal.id}` }, body: goal };
    }),
  );

  router.put(
    "/goals/:goalId",
    validateRequest({ params: GoalParamsSchema, body: ReplaceGoalSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { params, body } = getValidatedRequest<Params & { body: ReplaceGoal }>(response);
      const goal = await getUserServices(response).goals.replace(params.goalId, body, context);
      return { status: 200, headers: { ETag: etagOf(goal) }, body: goal };
    }),
  );

  router.delete(
    "/goals/:goalId",
    validateRequest({ params: GoalParamsSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { params } = getValidatedRequest<Params>(response);
      await getUserServices(response).goals.archive(params.goalId, context);
      return { status: 204 };
    }),
  );

  // Stores nothing, so it needs no idempotency key.
  router.post(
    "/goals/:goalId/projection",
    validateRequest({ params: GoalParamsSchema, body: GoalProjectionRequestSchema }),
    async (_request, response) => {
      const { params, body } = getValidatedRequest<Params & { body: GoalProjectionRequest }>(response);
      response.status(200).set("Cache-Control", "no-store")
        .json(await getUserServices(response).goals.project(params.goalId, body));
    },
  );

  return router;
}

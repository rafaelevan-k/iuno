import {
  CreateFinancialBaselineSchema,
  CreateRiskAssessmentSchema,
  CursorPaginationQuerySchema,
  type CreateFinancialBaseline,
  type CreateRiskAssessment,
  type CursorPaginationQuery,
} from "@iuno/contracts";
import { Router } from "express";

import { etagOf } from "../../http/etag.js";
import { idempotentMutation } from "../../http/idempotency.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

/** Mount behind `requireSession` and `provideUserServices`. */
export function createProfileRouter() {
  const router = Router();

  router.get(
    "/profile/financial-baselines",
    validateRequest({ query: CursorPaginationQuerySchema }),
    async (_request, response) => {
      const { query } = getValidatedRequest<{ query: CursorPaginationQuery }>(response);
      response.status(200).set("Cache-Control", "no-store")
        .json(await getUserServices(response).financialBaselines.list(query));
    },
  );

  router.get("/profile/financial-baselines/current", async (_request, response) => {
    const baseline = await getUserServices(response).financialBaselines.getCurrent();
    response.status(200).set("Cache-Control", "no-store").set("ETag", etagOf(baseline)).json(baseline);
  });

  router.post(
    "/profile/financial-baselines",
    validateRequest({ body: CreateFinancialBaselineSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { body } = getValidatedRequest<{ body: CreateFinancialBaseline }>(response);
      const baseline = await getUserServices(response).financialBaselines.create(body, context);
      return { status: 201, headers: { ETag: etagOf(baseline) }, body: baseline };
    }),
  );

  router.get("/risk-assessments/questionnaire", (_request, response) => {
    response.status(200).json(getUserServices(response).riskAssessments.getQuestionnaire());
  });

  router.get(
    "/risk-assessments",
    validateRequest({ query: CursorPaginationQuerySchema }),
    async (_request, response) => {
      const { query } = getValidatedRequest<{ query: CursorPaginationQuery }>(response);
      response.status(200).set("Cache-Control", "no-store")
        .json(await getUserServices(response).riskAssessments.list(query));
    },
  );

  router.get("/risk-assessments/current", async (_request, response) => {
    const assessment = await getUserServices(response).riskAssessments.getCurrent();
    response.status(200).set("Cache-Control", "no-store").set("ETag", etagOf(assessment)).json(assessment);
  });

  router.post(
    "/risk-assessments",
    validateRequest({ body: CreateRiskAssessmentSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { body } = getValidatedRequest<{ body: CreateRiskAssessment }>(response);
      const assessment = await getUserServices(response).riskAssessments.create(body, context);
      return { status: 201, headers: { ETag: etagOf(assessment) }, body: assessment };
    }),
  );

  return router;
}

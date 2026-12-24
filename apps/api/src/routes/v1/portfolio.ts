import {
  CreatePortfolioTransactionSchema,
  PortfolioPerformanceQuerySchema,
  PortfolioSummaryQuerySchema,
  PortfolioTransactionParamsSchema,
  PortfolioTransactionQuerySchema,
  ReplacePortfolioTransactionSchema,
  type CreatePortfolioTransaction,
  type PortfolioPerformanceQuery,
  type PortfolioSummaryQuery,
  type PortfolioTransactionQuery,
  type ReplacePortfolioTransaction,
} from "@iuno/contracts";
import { Router } from "express";

import { etagOf } from "../../http/etag.js";
import { idempotentMutation } from "../../http/idempotency.js";
import { getUserServices } from "../../http/user-services.js";
import {
  getValidatedRequest,
  validateRequest,
} from "../../http/validation.js";

type ValidatedBody<T> = { body: T };
type ValidatedParams = { params: { transactionId: string } };
type ValidatedQuery<T> = { query: T };

/** Mount behind `requireSession` and `provideUserServices`. */
export function createPortfolioRouter() {
  const router = Router();

  router.get(
    "/portfolio/summary",
    validateRequest({ query: PortfolioSummaryQuerySchema }),
    async (_request, response) => {
      const { portfolio } = getUserServices(response);
      const { query } = getValidatedRequest<ValidatedQuery<PortfolioSummaryQuery>>(response);
      response.status(200).set("Cache-Control", "no-store").json(await portfolio.getSummary(query));
    },
  );

  router.get(
    "/portfolio/performance",
    validateRequest({ query: PortfolioPerformanceQuerySchema }),
    async (_request, response) => {
      const { performance } = getUserServices(response);
      const { query } = getValidatedRequest<ValidatedQuery<PortfolioPerformanceQuery>>(response);
      response.status(200).set("Cache-Control", "no-store").json(await performance.getPerformance(query));
    },
  );

  router.get("/portfolio/contributions", async (_request, response) => {
    const { contributions } = getUserServices(response);
    response.status(200).set("Cache-Control", "no-store").json(await contributions.getContributions());
  });

  router.get(
    "/portfolio/transactions",
    validateRequest({ query: PortfolioTransactionQuerySchema }),
    async (_request, response) => {
      const { portfolio } = getUserServices(response);
      const { query } = getValidatedRequest<ValidatedQuery<PortfolioTransactionQuery>>(response);
      response.status(200).set("Cache-Control", "no-store").json(await portfolio.listTransactions(query));
    },
  );

  router.get(
    "/portfolio/transactions/:transactionId",
    validateRequest({ params: PortfolioTransactionParamsSchema }),
    async (_request, response) => {
      const { portfolio } = getUserServices(response);
      const { params } = getValidatedRequest<ValidatedParams>(response);
      const transaction = await portfolio.getTransaction(params.transactionId);
      response
        .status(200)
        .set("Cache-Control", "no-store")
        .set("ETag", etagOf(transaction))
        .json(transaction);
    },
  );

  router.post(
    "/portfolio/transactions",
    validateRequest({ body: CreatePortfolioTransactionSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { portfolio } = getUserServices(response);
      const { body } = getValidatedRequest<
        ValidatedBody<CreatePortfolioTransaction>
      >(response);
      const { transaction, replayed } = await portfolio.createTransaction(body, context);
      return {
        status: replayed ? 200 : 201,
        headers: {
          ETag: etagOf(transaction),
          Location: `/v1/portfolio/transactions/${transaction.id}`,
        },
        body: transaction,
        replayed,
      };
    }),
  );

  router.put(
    "/portfolio/transactions/:transactionId",
    validateRequest({
      params: PortfolioTransactionParamsSchema,
      body: ReplacePortfolioTransactionSchema,
    }),
    idempotentMutation(async (_request, response, context) => {
      const { portfolio } = getUserServices(response);
      const { params, body } = getValidatedRequest<
        ValidatedParams & ValidatedBody<ReplacePortfolioTransaction>
      >(response);
      const transaction = await portfolio.replaceTransaction(params.transactionId, body, context);
      return { status: 200, headers: { ETag: etagOf(transaction) }, body: transaction };
    }),
  );

  router.delete(
    "/portfolio/transactions/:transactionId",
    validateRequest({ params: PortfolioTransactionParamsSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { portfolio } = getUserServices(response);
      const { params } = getValidatedRequest<ValidatedParams>(response);
      await portfolio.voidTransaction(params.transactionId, context);
      return { status: 204 };
    }),
  );

  return router;
}

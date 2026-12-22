import {
  CreatePortfolioTransactionSchema,
  PortfolioTransactionParamsSchema,
  PortfolioTransactionQuerySchema,
  PROBLEM_CODES,
  ReplacePortfolioTransactionSchema,
  type CreatePortfolioTransaction,
  type ReplacePortfolioTransaction,
} from "@iuno/contracts";
import { Router, type Request, type RequestHandler } from "express";

import { ApiError } from "../../http/errors.js";
import {
  getValidatedRequest,
  validateRequest,
} from "../../http/validation.js";
import type { PortfolioOperations } from "../../portfolio/service.js";

type ValidatedBody<T> = { body: T };
type ValidatedParams = { params: { transactionId: string } };
type ValidatedQuery = { query: { includeVoided: boolean; limit: number } };

function requireOperations(
  operations: PortfolioOperations | undefined,
): asserts operations is PortfolioOperations {
  if (operations === undefined) {
    throw new ApiError(PROBLEM_CODES.serviceUnavailable);
  }
}

/** The request logger assigns this id and returns it as `X-Request-Id`. */
const mutationContext = (request: Request) => ({ traceId: String(request.id) });

export function createPortfolioRouter(operations?: PortfolioOperations) {
  const router = Router();
  const available: RequestHandler = (_request, _response, next) => {
    try {
      requireOperations(operations);
      next();
    } catch (error) {
      next(error);
    }
  };

  router.get("/instruments", available, async (_request, response) => {
    requireOperations(operations);
    response.status(200).json({ items: await operations.listInstruments() });
  });

  router.get("/portfolio/summary", available, async (_request, response) => {
    requireOperations(operations);
    response.status(200).set("Cache-Control", "no-store").json(await operations.getSummary());
  });

  router.get(
    "/portfolio/transactions",
    available,
    validateRequest({ query: PortfolioTransactionQuerySchema }),
    async (_request, response) => {
      requireOperations(operations);
      const { query } = getValidatedRequest<ValidatedQuery>(response);
      response.status(200).set("Cache-Control", "no-store").json({
        items: await operations.listTransactions(query),
      });
    },
  );

  router.post(
    "/portfolio/transactions",
    available,
    validateRequest({ body: CreatePortfolioTransactionSchema }),
    async (request, response) => {
      requireOperations(operations);
      const { body } = getValidatedRequest<
        ValidatedBody<CreatePortfolioTransaction>
      >(response);
      const result = await operations.createTransaction(body, mutationContext(request));
      response
        .status(result.replayed ? 200 : 201)
        .set("Cache-Control", "no-store")
        .set("Location", `/v1/portfolio/transactions/${result.transaction.id}`)
        .set("Idempotency-Replayed", String(result.replayed))
        .json(result.transaction);
    },
  );

  router.put(
    "/portfolio/transactions/:transactionId",
    available,
    validateRequest({
      params: PortfolioTransactionParamsSchema,
      body: ReplacePortfolioTransactionSchema,
    }),
    async (request, response) => {
      requireOperations(operations);
      const { params, body } = getValidatedRequest<
        ValidatedParams & ValidatedBody<ReplacePortfolioTransaction>
      >(response);
      response
        .status(200)
        .set("Cache-Control", "no-store")
        .json(await operations.replaceTransaction(params.transactionId, body, mutationContext(request)));
    },
  );

  router.delete(
    "/portfolio/transactions/:transactionId",
    available,
    validateRequest({ params: PortfolioTransactionParamsSchema }),
    async (request, response) => {
      requireOperations(operations);
      const { params } = getValidatedRequest<ValidatedParams>(response);
      await operations.voidTransaction(params.transactionId, mutationContext(request));
      response.status(204).end();
    },
  );

  return router;
}

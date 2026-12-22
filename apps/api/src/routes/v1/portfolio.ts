import {
  CreatePortfolioTransactionSchema,
  PortfolioTransactionParamsSchema,
  PortfolioTransactionQuerySchema,
  PROBLEM_CODES,
  ReplacePortfolioTransactionSchema,
  type CreatePortfolioTransaction,
  type ReplacePortfolioTransaction,
} from "@iuno/contracts";
import { Router, type RequestHandler } from "express";

import { ApiError } from "../../http/errors.js";
import { etagOf } from "../../http/etag.js";
import { idempotentMutation, type IdempotencyStore } from "../../http/idempotency.js";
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

export function createPortfolioRouter(
  operations?: PortfolioOperations,
  idempotencyStore?: IdempotencyStore,
) {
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

  router.get(
    "/portfolio/transactions/:transactionId",
    available,
    validateRequest({ params: PortfolioTransactionParamsSchema }),
    async (_request, response) => {
      requireOperations(operations);
      const { params } = getValidatedRequest<ValidatedParams>(response);
      const transaction = await operations.getTransaction(params.transactionId);
      response
        .status(200)
        .set("Cache-Control", "no-store")
        .set("ETag", etagOf(transaction))
        .json(transaction);
    },
  );

  router.post(
    "/portfolio/transactions",
    available,
    validateRequest({ body: CreatePortfolioTransactionSchema }),
    idempotentMutation(idempotencyStore, async (_request, response, context) => {
      requireOperations(operations);
      const { body } = getValidatedRequest<
        ValidatedBody<CreatePortfolioTransaction>
      >(response);
      const { transaction, replayed } = await operations.createTransaction(body, context);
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
    available,
    validateRequest({
      params: PortfolioTransactionParamsSchema,
      body: ReplacePortfolioTransactionSchema,
    }),
    idempotentMutation(idempotencyStore, async (_request, response, context) => {
      requireOperations(operations);
      const { params, body } = getValidatedRequest<
        ValidatedParams & ValidatedBody<ReplacePortfolioTransaction>
      >(response);
      const transaction = await operations.replaceTransaction(params.transactionId, body, context);
      return { status: 200, headers: { ETag: etagOf(transaction) }, body: transaction };
    }),
  );

  router.delete(
    "/portfolio/transactions/:transactionId",
    available,
    validateRequest({ params: PortfolioTransactionParamsSchema }),
    idempotentMutation(idempotencyStore, async (_request, response, context) => {
      requireOperations(operations);
      const { params } = getValidatedRequest<ValidatedParams>(response);
      await operations.voidTransaction(params.transactionId, context);
      return { status: 204 };
    }),
  );

  return router;
}

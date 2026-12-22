import {
  CommitImportSchema,
  CursorPaginationQuerySchema,
  ImportMappingParamsSchema,
  ImportParamsSchema,
  ImportRowQuerySchema,
  PreviewImportSchema,
  SaveImportMappingSchema,
  type CommitImport,
  type CursorPaginationQuery,
  type ImportRowQuery,
  type PreviewImport,
  type SaveImportMapping,
} from "@iuno/contracts";
import { createImportTemplate } from "@iuno/domain/imports";
import { Router } from "express";

import { idempotentMutation } from "../../http/idempotency.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

type ImportParams = { params: { importId: string } };

/** The one route that takes a whole file. As JSON it can be up to twice its own size. */
export const IMPORT_PREVIEW_PATH = "/imports/transactions/preview";
export const IMPORT_PREVIEW_BODY_LIMIT = "5mb";

/** Mount behind `requireSession` and `provideUserServices`. */
export function createImportRouter() {
  const router = Router();

  router.get("/imports/transactions/template", (_request, response) => {
    response.status(200).type("text/csv").attachment("template-transaksi-iuno.csv").send(createImportTemplate());
  });

  router.post(
    IMPORT_PREVIEW_PATH,
    validateRequest({ body: PreviewImportSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { body } = getValidatedRequest<{ body: PreviewImport }>(response);
      const batch = await getUserServices(response).imports.preview(body, context);
      return { status: 201, headers: { Location: `/v1/imports/${batch.id}` }, body: batch };
    }),
  );

  router.post(
    "/imports/transactions/commit",
    validateRequest({ body: CommitImportSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { body } = getValidatedRequest<{ body: CommitImport }>(response);
      const { batch, replayed } = await getUserServices(response).imports.commit(body, context);
      return { status: 200, body: batch, replayed };
    }),
  );

  router.get("/imports", validateRequest({ query: CursorPaginationQuerySchema }), async (_request, response) => {
    const { query } = getValidatedRequest<{ query: CursorPaginationQuery }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).imports.list(query));
  });

  router.post(
    "/imports/:importId/rollback",
    validateRequest({ params: ImportParamsSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { params } = getValidatedRequest<ImportParams>(response);
      const { batch, replayed } = await getUserServices(response).imports.rollBack(params.importId, context);
      return { status: 200, body: batch, replayed };
    }),
  );

  router.get("/imports/mappings", async (_request, response) => {
    response.status(200).set("Cache-Control", "no-store").json({ items: await getUserServices(response).imports.listMappings() });
  });

  router.post(
    "/imports/mappings",
    validateRequest({ body: SaveImportMappingSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { body } = getValidatedRequest<{ body: SaveImportMapping }>(response);
      return { status: 200, body: await getUserServices(response).imports.saveMapping(body, context) };
    }),
  );

  router.delete(
    "/imports/mappings/:mappingId",
    validateRequest({ params: ImportMappingParamsSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { params } = getValidatedRequest<{ params: { mappingId: string } }>(response);
      await getUserServices(response).imports.deleteMapping(params.mappingId, context);
      return { status: 204 };
    }),
  );

  router.get("/imports/:importId", validateRequest({ params: ImportParamsSchema }), async (_request, response) => {
    const { params } = getValidatedRequest<ImportParams>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).imports.getBatch(params.importId));
  });

  router.get(
    "/imports/:importId/rows",
    validateRequest({ params: ImportParamsSchema, query: ImportRowQuerySchema }),
    async (_request, response) => {
      const { params, query } = getValidatedRequest<ImportParams & { query: ImportRowQuery }>(response);
      response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).imports.listRows(params.importId, query));
    },
  );

  return router;
}

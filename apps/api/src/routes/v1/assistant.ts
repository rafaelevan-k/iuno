import {
  AskAssistantSchema, AssistantMessageParamsSchema, AssistantThreadParamsSchema, AssistantThreadQuerySchema,
  type AskAssistant, type AssistantEvent, type AssistantReceipt, type CursorPaginationQuery,
} from "@iuno/contracts";
import { Router, type RequestHandler } from "express";

import { EVENT_STREAM_DEFAULTS, readLastEventId, streamEvents, type EventStreamOptions } from "../../http/event-stream.js";
import { idempotentMutation } from "../../http/idempotency.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

type ThreadParams = { params: { threadId: string } };
type MessageParams = { params: { messageId: string } };

const accepted = (receipt: AssistantReceipt) => ({ status: 202, headers: { Location: `/v1/assistant/messages/${receipt.messageId}` }, body: receipt });
const isLast = ({ type }: AssistantEvent) => type === "completed" || type === "failed" || type === "cancelled";

/** Mount behind `requireSession` and `provideUserServices`. */
export function createAssistantRouter({ limitAi, eventStream = {} }: { limitAi: RequestHandler; eventStream?: Partial<EventStreamOptions> | undefined }) {
  const router = Router();

  router.get("/assistant/options", async (_request, response) => {
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).assistant.getOptions());
  });

  router.get("/assistant/threads", validateRequest({ query: AssistantThreadQuerySchema }), async (_request, response) => {
    const { query } = getValidatedRequest<{ query: CursorPaginationQuery }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).assistant.list(query));
  });

  router.post("/assistant/threads", limitAi, validateRequest({ body: AskAssistantSchema }), idempotentMutation(async (_request, response, context) => {
    const { body } = getValidatedRequest<{ body: AskAssistant }>(response);
    return accepted(await getUserServices(response).assistant.start(body, context));
  }));

  router.get("/assistant/threads/:threadId", validateRequest({ params: AssistantThreadParamsSchema }), async (_request, response) => {
    const { params } = getValidatedRequest<ThreadParams>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).assistant.get(params.threadId));
  });

  router.delete("/assistant/threads/:threadId", validateRequest({ params: AssistantThreadParamsSchema }), idempotentMutation(async (_request, response, context) => {
    const { params } = getValidatedRequest<ThreadParams>(response);
    await getUserServices(response).assistant.delete(params.threadId, context);
    return { status: 204 };
  }));

  router.post("/assistant/threads/:threadId/messages", limitAi, validateRequest({ params: AssistantThreadParamsSchema, body: AskAssistantSchema }), idempotentMutation(async (_request, response, context) => {
    const { params, body } = getValidatedRequest<ThreadParams & { body: AskAssistant }>(response);
    return accepted(await getUserServices(response).assistant.ask(params.threadId, body, context));
  }));

  router.get("/assistant/messages/:messageId", validateRequest({ params: AssistantMessageParamsSchema }), async (_request, response) => {
    const { params } = getValidatedRequest<MessageParams>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).assistant.getMessage(params.messageId));
  });

  router.get("/assistant/messages/:messageId/events", validateRequest({ params: AssistantMessageParamsSchema }), async (request, response) => {
    const { params: { messageId } } = getValidatedRequest<MessageParams>(response);
    const { assistant } = getUserServices(response);
    const after = readLastEventId(request);
    const { events } = await assistant.getMessage(messageId);
    // This is how a browser learns that it should not connect again.
    if (events.some((event) => isLast(event) && event.sequence <= after)) {
      response.status(204).set("Cache-Control", "no-store").end();
      return;
    }
    await streamEvents(response, { after, read: (last) => assistant.listEvents(messageId, last), isLast, options: { ...EVENT_STREAM_DEFAULTS, ...eventStream } });
  });

  router.post("/assistant/messages/:messageId/cancel", validateRequest({ params: AssistantMessageParamsSchema }), idempotentMutation(async (_request, response, context) => {
    const { params } = getValidatedRequest<MessageParams>(response);
    return { status: 200, body: await getUserServices(response).assistant.cancel(params.messageId, context) };
  }));

  return router;
}

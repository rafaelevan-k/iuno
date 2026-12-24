import { AssistantOptionsSchema, AssistantReceiptSchema, AssistantThreadPageSchema, AssistantThreadSchema, type AskAssistant } from "@iuno/contracts";
import { apiRequest, mutationHeaders, pagePath } from "./client";

export const getAssistantOptions = () => apiRequest("/v1/assistant/options", AssistantOptionsSchema);

export const getThreadPage = (page: { cursor?: string | null; limit?: number }) => apiRequest(pagePath("/v1/assistant/threads", page), AssistantThreadPageSchema);

export const getThread = (id: string) => apiRequest(`/v1/assistant/threads/${id}`, AssistantThreadSchema);

/** Starts a conversation when there is no thread yet. */
export const askAssistant = (threadId: string | null, input: AskAssistant, idempotencyKey: string) =>
  apiRequest(threadId === null ? "/v1/assistant/threads" : `/v1/assistant/threads/${threadId}/messages`, AssistantReceiptSchema, { method: "POST", headers: mutationHeaders(idempotencyKey), body: JSON.stringify(input) });

export const cancelQuestion = (messageId: string, idempotencyKey: string) =>
  apiRequest(`/v1/assistant/messages/${messageId}/cancel`, AssistantReceiptSchema, { method: "POST", headers: mutationHeaders(idempotencyKey) });

export const deleteThread = (id: string, idempotencyKey: string) =>
  apiRequest(`/v1/assistant/threads/${id}`, null, { method: "DELETE", headers: mutationHeaders(idempotencyKey) });

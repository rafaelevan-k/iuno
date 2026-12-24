import type { ZodType } from "zod";

import {
  AskAssistantSchema,
  AssistantEventSchema,
  AssistantMessageSchema,
  AssistantOptionsSchema,
  AssistantReceiptSchema,
  AssistantThreadPageSchema,
  AssistantThreadSchema,
} from "./assistant.js";

const jsonOf = (name: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${name}` } } });
const problem = { $ref: "#/components/responses/Problem" };
const validationProblem = { $ref: "#/components/responses/ValidationProblem" };
const conflictProblem = { $ref: "#/components/responses/ConflictProblem" };
const idempotencyKey = { $ref: "#/components/parameters/IdempotencyKey" };
const accepted = { description: "Accepted", headers: { Location: { description: "Where to follow the message", schema: { type: "string" } } }, content: jsonOf("AssistantReceipt") };
const idOf = (name: string) => ({ name, in: "path", required: true, schema: { type: "string", format: "uuid" } });

export const assistantSchemas: Record<string, ZodType> = {
  AskAssistant: AskAssistantSchema,
  AssistantReceipt: AssistantReceiptSchema,
  AssistantEvent: AssistantEventSchema,
  AssistantMessage: AssistantMessageSchema,
  AssistantThread: AssistantThreadSchema,
  AssistantThreadPage: AssistantThreadPageSchema,
  AssistantOptions: AssistantOptionsSchema,
};

export const assistantPaths = {
  "/v1/assistant/options": {
    get: {
      operationId: "getAssistantOptions",
      summary: "Get which data a question can use and what one costs",
      description: "Whether AI can be used at all, and what is left of the budget, is in `/v1/ai/usage`.",
      responses: { "200": { description: "Options", content: jsonOf("AssistantOptions") }, default: problem },
    },
  },
  "/v1/assistant/threads": {
    get: {
      operationId: "listAssistantThreads",
      summary: "List conversations, the latest question first",
      parameters: [{ $ref: "#/components/parameters/Cursor" }, { $ref: "#/components/parameters/Limit" }],
      responses: { "200": { description: "One page", content: jsonOf("AssistantThreadPage") }, "400": validationProblem, default: problem },
    },
    post: {
      operationId: "startAssistantThread",
      summary: "Start a conversation with its first question",
      description: "Answers at once; the answer is worked out in the background. Only `dataKinds` are used, and only as far as the question needs them. A question that asks what to buy ends with the outcome `recommendation` and is not sent to a model.",
      parameters: [idempotencyKey],
      requestBody: { required: true, content: jsonOf("AskAssistant") },
      responses: { "202": accepted, "400": validationProblem, "404": problem, "409": conflictProblem, default: problem },
    },
  },
  "/v1/assistant/threads/{threadId}": {
    parameters: [idOf("threadId")],
    get: {
      operationId: "getAssistantThread",
      summary: "Get a conversation with all of its messages",
      responses: { "200": { description: "The conversation", content: jsonOf("AssistantThread") }, "400": validationProblem, "404": problem, default: problem },
    },
    delete: {
      operationId: "deleteAssistantThread",
      summary: "Delete a conversation for good",
      description: "Also stops an answer that is still being worked out. What AI cost stays in the usage of the month.",
      parameters: [idempotencyKey],
      responses: { "204": { description: "Deleted" }, "400": validationProblem, "404": problem, "409": conflictProblem, default: problem },
    },
  },
  "/v1/assistant/threads/{threadId}/messages": {
    parameters: [idOf("threadId")],
    post: {
      operationId: "askAssistant",
      summary: "Ask something else in the same conversation",
      description: "Answers JOB_CONFLICT while the previous question is still being answered, or when the conversation is full.",
      parameters: [idempotencyKey],
      requestBody: { required: true, content: jsonOf("AskAssistant") },
      responses: { "202": accepted, "400": validationProblem, "404": problem, "409": conflictProblem, default: problem },
    },
  },
  "/v1/assistant/messages/{messageId}": {
    parameters: [idOf("messageId")],
    get: {
      operationId: "getAssistantMessage",
      summary: "Get a question, how far its answer has come, and the answer",
      responses: { "200": { description: "The message", content: jsonOf("AssistantMessage") }, "400": validationProblem, "404": problem, default: problem },
    },
  },
  "/v1/assistant/messages/{messageId}/events": {
    parameters: [idOf("messageId")],
    get: {
      operationId: "followAssistantMessage",
      summary: "Follow a message as server-sent events",
      description: "The `data` of each message is an AssistantEvent and its `id` the sequence number. It works like the stream of a recommendation job: connect again with `Last-Event-ID` to continue.",
      parameters: [{ name: "Last-Event-ID", in: "header", description: "Sends only what came after this event", schema: { type: "integer", minimum: 0 } }],
      responses: {
        "200": { description: "The events so far, and then each new one", content: { "text/event-stream": { schema: { type: "string" } } } },
        "204": { description: "The message is over and everything was sent before; do not connect again" },
        "400": validationProblem,
        "404": problem,
        default: problem,
      },
    },
  },
  "/v1/assistant/messages/{messageId}/cancel": {
    parameters: [idOf("messageId")],
    post: {
      operationId: "cancelAssistantMessage",
      summary: "Stop an answer",
      description: "One that was over already stays as it is, so look at the message afterwards.",
      parameters: [idempotencyKey],
      responses: { "200": { description: "The message is over", content: jsonOf("AssistantReceipt") }, "400": validationProblem, "404": problem, "409": conflictProblem, default: problem },
    },
  },
};

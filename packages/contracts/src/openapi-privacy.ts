import type { ZodType } from "zod";

import { AccountDeletionSchema, CurrentAccountDeletionSchema } from "./account-deletion.js";
import { CurrentDataExportSchema, DataExportFileSchema, DataExportSchema } from "./data-export.js";

const jsonOf = (name: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${name}` } } });
const problem = { $ref: "#/components/responses/Problem" };

export const privacySchemas: Record<string, ZodType> = {
  DataExport: DataExportSchema,
  CurrentDataExport: CurrentDataExportSchema,
  DataExportFile: DataExportFileSchema,
  AccountDeletion: AccountDeletionSchema,
  CurrentAccountDeletion: CurrentAccountDeletionSchema,
};

export const privacyPaths = {
  "/v1/account": {
    delete: {
      operationId: "deleteAccount",
      summary: "Have the account and everything about the user removed in 7 days",
      description: "Needs a sign-in of at most 10 minutes ago. It ends every session, this one included, and with them the exports and the notifications on devices. Whoever signs in again before the time is over can call it off. Asking again does not move the day. Once it is done nothing can be brought back.",
      parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
      responses: { "202": { description: "AccountDeletion", content: jsonOf("AccountDeletion") }, "400": { $ref: "#/components/responses/ValidationProblem" }, "409": { $ref: "#/components/responses/ConflictProblem" }, default: problem },
    },
  },
  "/v1/account/deletion": {
    get: {
      operationId: "getAccountDeletion",
      summary: "Get when the account is going to be removed",
      description: "`needsSignIn` says whether asking for a deletion would be refused, so the user can sign in again before confirming it.",
      responses: { "200": { description: "CurrentAccountDeletion", content: jsonOf("CurrentAccountDeletion") }, default: problem },
    },
    delete: {
      operationId: "cancelAccountDeletion",
      summary: "Keep the account after all",
      description: "Has the same answer when no deletion is planned.",
      parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
      responses: { "204": { description: "No deletion is planned" }, "400": { $ref: "#/components/responses/ValidationProblem" }, "409": { $ref: "#/components/responses/ConflictProblem" }, default: problem },
    },
  },
  "/v1/privacy/export": {
    get: {
      operationId: "getDataExport",
      summary: "Get how the last export that this session asked for is doing",
      responses: { "200": { description: "CurrentDataExport", content: jsonOf("CurrentDataExport") }, default: problem },
    },
    post: {
      operationId: "createDataExport",
      summary: "Ask for a file with everything about the user",
      description: "Needs a sign-in of at most 10 minutes ago. It is made in the background; as long as that takes, asking again gives the same one. After that a new one replaces it. The file can be fetched for 24 hours, and only by the session that asked for it: signing out removes it.",
      parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
      responses: { "202": { description: "DataExport", content: jsonOf("DataExport") }, "400": { $ref: "#/components/responses/ValidationProblem" }, "409": { $ref: "#/components/responses/ConflictProblem" }, "503": problem, default: problem },
    },
  },
  "/v1/privacy/export/{exportId}/download": {
    parameters: [{ name: "exportId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
    get: {
      operationId: "downloadDataExport",
      summary: "Fetch the file of an export",
      description: "A ZIP with a `DataExportFile`, a CSV per kind of data, and the transactions as files that can be imported again.",
      responses: { "200": { description: "The file", content: { "application/zip": { schema: { type: "string", format: "binary" } } } }, "404": problem, default: problem },
    },
  },
};

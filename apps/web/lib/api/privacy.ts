import { AccountDeletionSchema, CurrentAccountDeletionSchema, CurrentDataExportSchema, DataExportSchema } from "@iuno/contracts";
import { API_BASE, apiRequest, mutationHeaders } from "./client";

const EXPORT = "/v1/privacy/export";
const DELETION = "/v1/account/deletion";

/** The last one that this session asked for. */
export const getDataExport = async () => (await apiRequest(EXPORT, CurrentDataExportSchema)).export;
export const requestDataExport = (idempotencyKey: string) => apiRequest(EXPORT, DataExportSchema, { method: "POST", headers: mutationHeaders(idempotencyKey) });
export const dataExportAddress = (id: string) => `${API_BASE}${EXPORT}/${id}/download`;

export const getAccountDeletion = () => apiRequest(DELETION, CurrentAccountDeletionSchema);
/** Ends every session, this one included. */
export const deleteAccount = (idempotencyKey: string) => apiRequest("/v1/account", AccountDeletionSchema, { method: "DELETE", headers: mutationHeaders(idempotencyKey) });
export const cancelAccountDeletion = (idempotencyKey: string) => apiRequest(DELETION, null, { method: "DELETE", headers: mutationHeaders(idempotencyKey) });

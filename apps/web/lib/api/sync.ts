import { SyncCompletedSchema, SyncConflictListSchema, SyncConflictPreviewSchema, type ResolveSyncConflict } from "@iuno/contracts";
import { apiRequest, mutationHeaders } from "./client";

const CONFLICTS = "/v1/sync/conflicts";

export const getConflicts = () => apiRequest(CONFLICTS, SyncConflictListSchema);

/** What a choice about a transaction would do. Nothing is stored. */
export const previewConflict = (id: string, choice: ResolveSyncConflict) =>
  apiRequest(`${CONFLICTS}/${id}/preview`, SyncConflictPreviewSchema, { method: "POST", body: JSON.stringify(choice) });

export const resolveConflict = (id: string, choice: ResolveSyncConflict, idempotencyKey: string) =>
  apiRequest(`${CONFLICTS}/${id}/resolve`, SyncCompletedSchema, { method: "POST", headers: mutationHeaders(idempotencyKey), body: JSON.stringify(choice) });

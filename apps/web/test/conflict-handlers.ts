import { PROBLEM_CODES, ResolveSyncConflictSchema, SyncCompletedSchema, SyncConflictListSchema, SyncConflictPreviewSchema, type ResolveSyncConflict, type SyncConflict, type SyncConflictPreview } from "@iuno/contracts";
import { http, HttpResponse, type HttpHandler } from "msw";
import { fixture } from "./fixtures";
import { problem, rejectMissingKey } from "./problems";

const NO_CHANGE: SyncConflictPreview = { cashBefore: "0", cashAfter: "0", holdings: [] };

/** What the user has to choose between. A test changes `state.open` to let something happen on another device. */
export function conflictHandlers(open: SyncConflict[] = [], preview = NO_CHANGE) {
  const state = { open: [...open], chosen: [] as ({ id: string } & ResolveSyncConflict)[] };
  /** Refuses like the API: when it is settled already, or the user saw another version. */
  const refuse = (request: Request, id: unknown, { serverVersion }: ResolveSyncConflict) => {
    const conflict = state.open.find((item) => item.id === id);
    return conflict && (conflict.server?.version ?? null) === serverVersion ? null : problem(request, 412, PROBLEM_CODES.preconditionFailed, "The version on the server changed.");
  };
  const handlers: HttpHandler[] = [
    http.get("*/v1/sync/conflicts", () => HttpResponse.json(fixture(SyncConflictListSchema, { items: state.open, total: state.open.length }))),
    http.post("*/v1/sync/conflicts/:id/preview", async ({ request, params }) =>
      refuse(request, params.id, ResolveSyncConflictSchema.parse(await request.json())) ?? HttpResponse.json(fixture(SyncConflictPreviewSchema, preview))),
    http.post("*/v1/sync/conflicts/:id/resolve", async ({ request, params }) => {
      const choice = ResolveSyncConflictSchema.parse(await request.json());
      const refusal = rejectMissingKey(request) ?? refuse(request, params.id, choice);
      if (refusal) return refusal;
      const { id, entityId, server } = state.open.find((item) => item.id === params.id)!;
      state.open = state.open.filter((item) => item.id !== id);
      state.chosen.push({ id, ...choice });
      return HttpResponse.json(fixture(SyncCompletedSchema, { id, status: "completed", outcome: choice.choice === "server" ? "server_kept" : "applied", entityId, version: server?.version ?? null }));
    }),
  ];
  return { handlers, state };
}

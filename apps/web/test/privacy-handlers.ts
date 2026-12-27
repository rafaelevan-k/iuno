import { AccountDeletionSchema, CurrentAccountDeletionSchema, CurrentDataExportSchema, DataExportSchema, PROBLEM_CODES, type AccountDeletion, type DataExport } from "@iuno/contracts";
import { http, HttpResponse, type HttpHandler } from "msw";
import { fixture } from "./fixtures";
import { problem, rejectMissingKey } from "./problems";

export const makeExport = (overrides: Partial<DataExport> = {}): DataExport => fixture(DataExportSchema, {
  id: "0b8f7a52-1d1c-4c61-9d5e-5f0a3a6f7b10", status: "queued", requestedAt: "2026-12-27T03:00:00.000Z", completedAt: null, expiresAt: null, sizeBytes: null, ...overrides,
});
export const READY = makeExport({ status: "ready", completedAt: "2026-12-27T03:00:20.000Z", expiresAt: "2026-12-28T03:00:20.000Z", sizeBytes: 1_240_000 });
export const DELETION: AccountDeletion = fixture(AccountDeletionSchema, { id: "5e1c9d1b-7f0a-4b57-8a43-0f7c4f0d2a11", requestedAt: "2026-12-27T03:00:00.000Z", scheduledFor: "2027-01-03T03:00:00.000Z" });

type InitialState = {
  export?: DataExport | null;
  deletion?: AccountDeletion | null;
  /** Signed in more than 10 minutes ago. */
  isOld?: boolean;
  /** Without a key for the journal. */
  isPrepared?: boolean;
};

/** Exports and deleting the account, as the API answers. `state` shows what is planned; a test finishes the export itself. */
export function privacyHandlers({ export: initial = null, deletion = null, isOld = false, isPrepared = true }: InitialState = {}) {
  const state = { export: initial, deletion, isOld, isSignedIn: true, requests: 0 };
  const signedIn = (answer: (request: Request) => Response) => ({ request }: { request: Request }) => state.isSignedIn ? answer(request) : problem(request, 401, PROBLEM_CODES.authenticationRequired, "Masuk dulu.");
  const recent = (answer: (request: Request) => Response) => signedIn((request) => state.isOld ? problem(request, 403, PROBLEM_CODES.reauthenticationRequired, "Masuk lagi dulu.") : rejectMissingKey(request) ?? answer(request));

  const handlers: HttpHandler[] = [
    http.get("*/v1/privacy/export", signedIn(() => HttpResponse.json(fixture(CurrentDataExportSchema, { export: state.export })))),
    http.post("*/v1/privacy/export", recent((request) => {
      if (!isPrepared) return problem(request, 503, PROBLEM_CODES.serviceUnavailable, "Ekspor data belum disiapkan di server.");
      state.requests += 1;
      state.export = makeExport();
      return HttpResponse.json(state.export, { status: 202 });
    })),
    http.get("*/v1/account/deletion", signedIn(() => HttpResponse.json(fixture(CurrentAccountDeletionSchema, { deletion: state.deletion, needsSignIn: state.isOld })))),
    http.delete("*/v1/account", recent(() => {
      state.deletion = DELETION;
      state.isSignedIn = false;
      return HttpResponse.json(DELETION, { status: 202 });
    })),
    http.delete("*/v1/account/deletion", signedIn((request) => {
      const rejected = rejectMissingKey(request);
      if (rejected) return rejected;
      state.deletion = null;
      return new HttpResponse(null, { status: 204 });
    })),
  ];
  return { state, handlers };
}

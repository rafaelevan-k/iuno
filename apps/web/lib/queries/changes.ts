import { SyncBatchResultSchema, type SyncOperationInput } from "@iuno/contracts";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useRef } from "react";
import { IunoApiError, type ApiErrorCode } from "@/lib/api/client";
import { directOperationOf, planChange, planDiscard, type Change, type Problem } from "@/lib/offline/chain";
import { isConnected, reportAnswer } from "@/lib/offline/connection";
import { lookNow, whileHidden } from "@/lib/offline/pending";
import type { Answer } from "@/lib/offline/send";
import { findOperation, isInQueue, postBatch, retryOperations, sendQueue, writeOperation } from "@/lib/offline/storage";
import { sendInBackground } from "@/lib/service-worker";
import { instrumentKeys } from "./instruments";
import { refreshJournal } from "./journal-keys";
import { ledgerMayDiffer, refreshLedger } from "./portfolio";
import { checkService } from "./service";
import { accountQuery, useAccount } from "./session";
import { conflictKeys } from "./sync-keys";

/** The change is safe on this device by then, so a form does not have to wait any longer. */
const WAIT_FOR_ANSWER_MS = 10_000;
const WAIT_FOR_REFRESH_MS = 4_000;
const pause = (ms: number) => new Promise<null>((resolve) => { setTimeout(resolve, ms, null); });

/** An answer about one change, as if it were the answer to an ordinary request. */
export function errorOf({ code, message, issues }: Problem) {
  const errors = issues.map(({ path: [first, ...rest], ...issue }) => ({ ...issue, path: first === undefined ? [] : [first === "data" ? "body" : first, ...rest] }));
  const status = code === "PORTFOLIO_CONFLICT" ? 409 : code === "RESOURCE_NOT_FOUND" ? 404 : 400;
  return new IunoApiError(code as ApiErrorCode, status, {
    problem: { type: "about:blank", title: code, status, detail: message || code, instance: "/", code: code as never, ...(errors.length > 0 ? { errors } : {}) },
  });
}

async function post(operations: readonly SyncOperationInput[]): Promise<Answer> {
  const answer = await postBatch(operations, (body) => SyncBatchResultSchema.safeParse(body).data?.results ?? null);
  if (answer.kind !== "unreachable") reportAnswer();
  return answer;
}

/** Sends what waits on this device. `everything`: also what was to be tried later. */
export async function synchronize(client: QueryClient, options: { everything?: boolean } = {}) {
  await lookNow();
  const sending = await sendQueue(post, options);
  if (sending.end === "unreachable") checkService(client);
  // Asking who is signed in leads to the sign-in page. The queue stays.
  if (sending.end === "signed-out") void client.invalidateQueries({ queryKey: accountQuery.queryKey });
  if (sending.results.some(({ status }) => status === "conflict")) void client.invalidateQueries({ queryKey: conflictKeys.all });
  return sending;
}

export type Saved = {
  /** `nowhere`: it had never left this device, and is gone. `conflict`: the user has to choose between two versions. */
  at: "server" | "device" | "conflict" | "nowhere";
  /** Together with what was changed elsewhere. */
  isMerged: boolean;
};

/** Without storage on this device. The form keeps the change, and with it the ID, until this works. */
async function saveDirectly(change: Change): Promise<Saved> {
  const answer = await post([directOperationOf(change)]);
  if (answer.kind === "signed-out") throw new IunoApiError("AUTHENTICATION_REQUIRED", 401);
  if (answer.kind === "unreachable") throw new IunoApiError(answer.isTimeout ? "TIMEOUT" : "NETWORK", 0);
  if (answer.kind === "refused") throw errorOf(answer.problem);
  if (answer.kind === "later") throw new IunoApiError(answer.problem.code as ApiErrorCode, 500, answer.waitMs > 0 ? { retryAfter: answer.waitMs / 1000 } : {});
  const result = answer.results.find(({ id }) => id === change.id);
  if (result?.status === "completed") return { at: "server", isMerged: result.outcome === "merged" };
  if (result?.status === "conflict") return { at: "conflict", isMerged: false };
  throw result?.status === "failed" ? errorOf(result) : new IunoApiError("INVALID_RESPONSE", 200);
}

const discard = (accountId: string, entityId: string) => writeOperation(accountId, entityId, planDiscard);

async function saveChange(client: QueryClient, accountId: string | undefined, change: Change): Promise<Saved> {
  if (accountId === undefined) return saveDirectly(change);
  return whileHidden(change.id, async () => {
    const written = await writeOperation(accountId, change.entityId, (chain) => planChange(chain, change));
    if (written === null) return saveDirectly(change);
    if (written.id === null) return { at: "nowhere", isMerged: false };
    const sending = isConnected()
      ? await Promise.race([synchronize(client), pause(WAIT_FOR_ANSWER_MS)])
      : null;
    const left = await findOperation(change.id);
    if (left === undefined) return { at: "server", isMerged: sending?.results.some((result) => result.id === change.id && result.status === "completed" && result.outcome === "merged") ?? false };
    if (left.status === "conflict") return { at: "conflict", isMerged: false };
    if (left.status === "failed" && left.problem !== null) {
      // The form still has it. What had been waiting before stays, in case the form is closed.
      if (!written.replaced) await discard(accountId, change.entityId);
      throw errorOf(left.problem);
    }
    sendInBackground();
    return { at: "device", isMerged: false };
  });
}

type New<Of> = Of extends Change ? Omit<Of, "id" | "entityId"> & { /** Null for something new. */ entityId: string | null } : never;
export type NewChange = New<Change>;

/** Everything that is calculated from what changed. Done once it is on screen. */
export const refreshAfter = (client: QueryClient, changes: readonly NewData[]) => Promise.all([
  changes.some(({ entity }) => entity === "journal_entry") && refreshJournal(client),
  changes.some(({ entity }) => entity === "transaction") && refreshLedger(client),
  changes.some(({ data }) => data !== null && "instrument" in data) && client.invalidateQueries({ queryKey: instrumentKeys.all }),
]);
type NewData = { entity: Change["entity"]; data: object | null };

/**
 * Saves a change: first on this device, then on the server. The result says how
 * far it got, and an error that the user has to correct something. The same
 * change keeps its ID, so trying again never saves it twice. `instead` takes
 * over what happens to it, for a form that settles a conflict.
 */
export function useSaveChange(instead?: (data: Change["data"]) => Promise<Saved>) {
  const client = useQueryClient();
  const accountId = useAccount().data?.id;
  const last = useRef({ text: "", id: "", entityId: "" });
  return useMutation({
    mutationFn: async (change: NewChange) => {
      if (instead) return instead(change.data);
      const text = JSON.stringify([change.entity, change.entityId, change.seen?.version, change.after?.id, change.data]);
      if (last.current.text !== text) last.current = { text, id: crypto.randomUUID(), entityId: change.entityId ?? crypto.randomUUID() };
      const { id, entityId } = last.current;
      const saved = await saveChange(client, accountId, { ...change, id, entityId });
      // The next change has to start from the new version, so the form waits for it. It is saved either way.
      if (saved.at === "server" || saved.at === "conflict") await Promise.race([refreshAfter(client, [change]), pause(WAIT_FOR_REFRESH_MS)]);
      return saved;
    },
    // What is on screen may be behind, or the change may have been saved after all.
    onError: (error, change) => { if (ledgerMayDiffer(error)) void refreshAfter(client, [change]); },
  });
}

/** Throws away what the server does not have of an entry. The result says whether there was anything. */
export function useDiscardChange() {
  const accountId = useAccount().data?.id;
  return useCallback(async (entityId: string) => accountId !== undefined && (await discard(accountId, entityId))?.replaced === true, [accountId]);
}

/** For what can only happen after everything that was done to an entry has arrived. */
export function useBringUpToDate() {
  const client = useQueryClient();
  return useCallback(async (entityId: string) => {
    if (await isInQueue(entityId)) await synchronize(client, { everything: true });
    if (await isInQueue(entityId)) throw new IunoApiError("NETWORK", 0);
  }, [client]);
}

/** Tries again what failed, of one entry or of all, together with everything that waits. */
export function useSendAgain() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (entityId?: string) => {
      await retryOperations(entityId);
      return synchronize(client, { everything: true });
    },
  });
}

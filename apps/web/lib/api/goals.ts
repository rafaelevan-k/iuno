import { GoalPageSchema, GoalProjectionSchema, GoalSchema, MAX_PAGE_SIZE, type CreateGoal, type Goal, type GoalProjectionRequest, type ReplaceGoal } from "@iuno/contracts";
import { apiRequest, mutationHeaders, nextCursor, pagePath } from "./client";

const GOALS = "/v1/goals";

/** What the user chooses about a projection; the API fills in the rest. */
export type ProjectionInput = Partial<GoalProjectionRequest>;

/** Every goal that is not archived, the most important first, or only the archived ones. */
export async function getGoals({ archived = false } = {}): Promise<Goal[]> {
  const goals: Goal[] = [];
  let cursor: string | null = null;
  do {
    const page: Awaited<ReturnType<typeof getPage>> = await getPage(cursor, archived);
    goals.push(...page.items);
    cursor = nextCursor(page);
  } while (cursor !== null);
  return goals;
}

const getPage = (cursor: string | null, archived: boolean) =>
  apiRequest(`${pagePath(GOALS, { cursor, limit: MAX_PAGE_SIZE })}${archived ? "&status=archived" : ""}`, GoalPageSchema);

export const createGoal = (input: CreateGoal, idempotencyKey: string) =>
  apiRequest(GOALS, GoalSchema, { method: "POST", headers: mutationHeaders(idempotencyKey), body: JSON.stringify(input) });

export const replaceGoal = ({ id, version }: Goal, input: ReplaceGoal, idempotencyKey: string) =>
  apiRequest(`${GOALS}/${id}`, GoalSchema, { method: "PUT", headers: mutationHeaders(idempotencyKey, version), body: JSON.stringify(input) });

export const archiveGoal = ({ id, version }: Goal, idempotencyKey: string) =>
  apiRequest<void>(`${GOALS}/${id}`, null, { method: "DELETE", headers: mutationHeaders(idempotencyKey, version) });

/** Calculates another plan. Nothing is stored. */
export const projectGoal = (id: string, input: ProjectionInput) =>
  apiRequest(`${GOALS}/${id}/projection`, GoalProjectionSchema, { method: "POST", body: JSON.stringify(input) });

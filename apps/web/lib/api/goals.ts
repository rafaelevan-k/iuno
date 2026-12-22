import { GoalPageSchema, GoalSchema, MAX_PAGE_SIZE, type CreateGoal, type Goal, type ReplaceGoal } from "@iuno/contracts";
import { apiRequest, mutationHeaders, nextCursor, pagePath } from "./client";

const GOALS = "/v1/goals";

/** Every goal that is not archived, the most important first. */
export async function getGoals(): Promise<Goal[]> {
  const goals: Goal[] = [];
  let cursor: string | null = null;
  do {
    const page: Awaited<ReturnType<typeof getPage>> = await getPage(cursor);
    goals.push(...page.items);
    cursor = nextCursor(page);
  } while (cursor !== null);
  return goals;
}

const getPage = (cursor: string | null) => apiRequest(pagePath(GOALS, { cursor, limit: MAX_PAGE_SIZE }), GoalPageSchema);

export const createGoal = (input: CreateGoal, idempotencyKey: string) =>
  apiRequest(GOALS, GoalSchema, { method: "POST", headers: mutationHeaders(idempotencyKey), body: JSON.stringify(input) });

export const replaceGoal = ({ id, version }: Goal, input: ReplaceGoal, idempotencyKey: string) =>
  apiRequest(`${GOALS}/${id}`, GoalSchema, { method: "PUT", headers: mutationHeaders(idempotencyKey, version), body: JSON.stringify(input) });

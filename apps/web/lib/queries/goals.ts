import type { CreateGoal, Goal, ReplaceGoal } from "@iuno/contracts";
import { keepPreviousData, queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { archiveGoal, createGoal, getGoals, projectGoal, replaceGoal, type ProjectionInput } from "@/lib/api/goals";
import { onboardingKeys } from "./onboarding";
import { usePageQuery } from "./use-page-query";

export const goalKeys = {
  all: ["goals"] as const,
  list: ["goals", "list"] as const,
  archived: ["goals", "archived"] as const,
  projection: ({ id, version }: Goal, input: ProjectionInput | null) => ["goals", "projection", id, version, input] as const,
};

export const goalsQuery = queryOptions({ queryKey: goalKeys.list, queryFn: () => getGoals() });
export const useGoals = () => usePageQuery(goalsQuery);

export const useArchivedGoals = ({ enabled }: { enabled: boolean }) =>
  useQuery({ queryKey: goalKeys.archived, queryFn: () => getGoals({ archived: true }), enabled });

/** Pass `null` while there is nothing to calculate. The last answer stays until the next one is there. */
export const useGoalProjection = (goal: Goal, input: ProjectionInput | null) =>
  useQuery({ queryKey: goalKeys.projection(goal, input), queryFn: () => projectGoal(goal.id, input ?? {}), enabled: input !== null, placeholderData: keepPreviousData });

/** The order in which the API lists them. */
const byImportance = (a: Goal, b: Goal) =>
  a.priority - b.priority || a.targetDate.localeCompare(b.targetDate) || a.id.localeCompare(b.id);

function showSaved(queryClient: QueryClient, saved: Goal) {
  const without = (goals: Goal[] | undefined) => goals?.filter(({ id }) => id !== saved.id);
  queryClient.setQueryData<Goal[]>(goalKeys.list, (goals) => goals && [...(without(goals) ?? []), saved].sort(byImportance));
  queryClient.setQueryData<Goal[]>(goalKeys.archived, without);
  // The step that needs a goal is open now.
  void queryClient.invalidateQueries({ queryKey: onboardingKeys.progress });
}

/** One key per intended change: keep it when sending the same change again. */
type Keyed = { goal: Goal; idempotencyKey: string };

/** Adds a goal, or replaces `goal` and leaves its status as it is. */
export function useSaveGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ goal, input, idempotencyKey }: { goal: Goal | null; input: CreateGoal; idempotencyKey: string }) =>
      goal === null
        ? createGoal(input, idempotencyKey)
        : replaceGoal(goal, { ...input, status: goal.status === "archived" ? "active" : goal.status }, idempotencyKey),
    onSuccess: (saved) => showSaved(queryClient, saved),
  });
}

/** Changes only the status. An archived goal comes back. */
export function useSetGoalStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ goal, status, idempotencyKey }: Keyed & { status: ReplaceGoal["status"] }) => {
      const { name, targetAmount, targetDate, priority, liquidityNeed, targetAllocation } = goal;
      return replaceGoal(goal, { name, targetAmount, targetDate, priority, liquidityNeed, targetAllocation, status }, idempotencyKey);
    },
    onSuccess: (saved) => showSaved(queryClient, saved),
    // The goal may have changed elsewhere. Waits, so the message comes together with the latest data.
    onError: () => queryClient.invalidateQueries({ queryKey: goalKeys.all }),
  });
}

export function useArchiveGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ goal, idempotencyKey }: Keyed) => archiveGoal(goal, idempotencyKey),
    onSuccess: (_nothing, { goal }) => {
      queryClient.setQueryData<Goal[]>(goalKeys.list, (goals) => goals?.filter(({ id }) => id !== goal.id));
      void queryClient.invalidateQueries({ queryKey: goalKeys.archived });
      void queryClient.invalidateQueries({ queryKey: onboardingKeys.progress });
    },
    onError: () => queryClient.invalidateQueries({ queryKey: goalKeys.all }),
  });
}

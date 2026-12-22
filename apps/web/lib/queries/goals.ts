import type { CreateGoal, Goal } from "@iuno/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createGoal, getGoals, replaceGoal } from "@/lib/api/goals";
import { onboardingKeys } from "./onboarding";

export const goalKeys = {
  list: ["goals", "list"] as const,
};

export const useGoals = () => useQuery({ queryKey: goalKeys.list, queryFn: getGoals });

/** The order in which the API lists them. */
const byImportance = (a: Goal, b: Goal) =>
  a.priority - b.priority || a.targetDate.localeCompare(b.targetDate) || a.id.localeCompare(b.id);

/** Adds a goal, or replaces `goal` and leaves its status as it is. */
export function useSaveGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ goal, input, idempotencyKey }: { goal: Goal | null; input: CreateGoal; idempotencyKey: string }) =>
      goal === null
        ? createGoal(input, idempotencyKey)
        : replaceGoal(goal, { ...input, status: goal.status === "archived" ? "active" : goal.status }, idempotencyKey),
    onSuccess: (saved) => {
      queryClient.setQueryData<Goal[]>(goalKeys.list, (goals) => goals && [...goals.filter(({ id }) => id !== saved.id), saved].sort(byImportance));
      // The step that needs a goal is open now.
      void queryClient.invalidateQueries({ queryKey: onboardingKeys.progress });
    },
  });
}

import type { BehaviorSignal, CorrectBehaviorSignal } from "@iuno/contracts";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { answerSignal, correctSignal, getSignalPage, removeSignal } from "@/lib/api/behavior";

export const signalKeys = {
  all: ["behavior-signals"] as const,
  current: ["behavior-signals", "current"] as const,
  history: ["behavior-signals", "history"] as const,
};

const PAGE_SIZE = 20;

/** Those that count now. The server looks for them in the background, so they are looked up again on every visit. */
export const useCurrentSignals = () =>
  useQuery({ queryKey: signalKeys.current, queryFn: async () => (await getSignalPage({ status: "current", limit: PAGE_SIZE })).items, staleTime: 0 });

/** Those that count no more. Only asked for once the user wants to see them. */
export const useEarlierSignals = (enabled: boolean) =>
  useInfiniteQuery({
    queryKey: signalKeys.history,
    queryFn: ({ pageParam }) => getSignalPage({ status: "all", limit: PAGE_SIZE, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: ({ pageInfo }) => pageInfo.nextCursor ?? undefined,
    select: ({ pages }) => pages.flatMap(({ items }) => items).filter(({ isInForce }) => !isInForce),
    staleTime: 0,
    enabled,
  });

/** One key per intended change: keep it when sending the same change again. */
type Keyed<Input> = Input & { signal: BehaviorSignal; idempotencyKey: string };

/** After a failure too: what is on screen may be outdated. */
function useRefreshSignals() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: signalKeys.all });
}

export function useAnswerSignal() {
  const onSettled = useRefreshSignals();
  return useMutation({ mutationFn: ({ signal, answer, idempotencyKey }: Keyed<{ answer: "confirm" | "dismiss" }>) => answerSignal(signal, answer, idempotencyKey), onSettled });
}

export function useCorrectSignal() {
  const onSettled = useRefreshSignals();
  return useMutation({ mutationFn: ({ signal, input, idempotencyKey }: Keyed<{ input: CorrectBehaviorSignal }>) => correctSignal(signal, input, idempotencyKey), onSettled });
}

export function useRemoveSignal() {
  const onSettled = useRefreshSignals();
  return useMutation({ mutationFn: ({ signal, idempotencyKey }: Keyed<object>) => removeSignal(signal, idempotencyKey), onSettled });
}

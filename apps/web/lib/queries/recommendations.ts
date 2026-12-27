import { RecommendationJobEventSchema, type CreateRecommendationRequest, type RecommendationAction, type RecommendationDecision, type RecommendationJob, type RecommendationJobEvent, type RecordDecision } from "@iuno/contracts";
import { infiniteQueryOptions, keepPreviousData, queryOptions, skipToken, useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { IunoApiError } from "@/lib/api/client";
import { followEvents } from "@/lib/api/events";
import { cancelRecommendationJob, getDecisions, getRecommendation, getRecommendationJob, getRecommendationPage, recordDecision, requestRecommendation, retryRecommendationJob } from "@/lib/api/recommendations";
import { reviewKeys } from "./journal-keys";
import { onboardingKeys } from "./onboarding";
import { riskProfileKeys } from "./risk-profile";
import { usePageQuery } from "./use-page-query";

const POLL_MS = 1_500;
/** While events arrive by themselves: a proxy that holds them back would go unnoticed. */
const CHECK_MS = 10_000;

export const recommendationKeys = {
  history: (action: RecommendationAction | undefined) => ["recommendations", "history", action ?? "all"] as const,
  latest: ["recommendations", "latest"] as const,
  ones: ["recommendations", "one"] as const,
  one: (id: string) => [...recommendationKeys.ones, id] as const,
  decisionsOfAll: ["recommendations", "decisions"] as const,
  decisions: (id: string) => [...recommendationKeys.decisionsOfAll, id] as const,
  job: (id: string) => ["recommendations", "job", id] as const,
  /** The jobs that are followed from any page. */
  watched: ["recommendations", "watched"] as const,
};

export const isRunning = (job: RecommendationJob | undefined) => job !== undefined && job.completedAt === null;

function statusAfter(event: RecommendationJobEvent): RecommendationJob["status"] {
  switch (event.type) {
    case "stage": return event.stage === "explanation" ? "synthesizing" : event.stage === "validation" ? "validating" : "evaluating";
    case "retrying": return "pending";
    default: return event.type;
  }
}

/** The job after this event, or the same job when it is not the next one. */
function withEvent(job: RecommendationJob, event: RecommendationJobEvent): RecommendationJob {
  if (event.sequence !== job.events.length + 1) return job;
  return {
    ...job,
    status: statusAfter(event),
    completedAt: event.type === "stage" || event.type === "retrying" ? null : event.at,
    recommendationId: event.type === "completed" ? event.recommendationId : null,
    events: [...job.events, event],
  };
}

/** An answer that was under way can be older than what an event told meanwhile. */
const keepNewest = (known: unknown, answer: unknown) => {
  const [before, after] = [known, answer] as [RecommendationJob | undefined, RecommendationJob];
  return before !== undefined && before.events.length > after.events.length ? before : after;
};

/** A job as it is now. Follows it until it is over, also in a tab that is not on screen. */
export function useRecommendationJob(id: string) {
  const queryClient = useQueryClient();
  const [hasStream, setHasStream] = useState(true);
  const query = useQuery({
    queryKey: recommendationKeys.job(id),
    queryFn: () => getRecommendationJob(id),
    staleTime: 0,
    structuralSharing: keepNewest,
    refetchInterval: ({ state: { data } }) => isRunning(data) && (hasStream ? CHECK_MS : POLL_MS),
    refetchIntervalInBackground: true,
  });

  const running = isRunning(query.data);
  useEffect(() => {
    if (!running) return;
    const queryKey = recommendationKeys.job(id);
    return followEvents(`/v1/recommendation-jobs/${id}/events`, RecommendationJobEventSchema, {
      onEvent: (event) => {
        const job = queryClient.getQueryData<RecommendationJob>(queryKey);
        // The stream starts at the first event, also when some of them are known already.
        if (job === undefined || event.sequence <= job.events.length) return;
        const next = withEvent(job, event);
        if (next === job) void queryClient.invalidateQueries({ queryKey });
        else queryClient.setQueryData(queryKey, next);
      },
      onGiveUp: () => setHasStream(false),
    });
  }, [queryClient, id, running]);
  return query;
}

export const recommendationQuery = (id: string) => queryOptions({ queryKey: recommendationKeys.one(id), queryFn: () => getRecommendation(id), staleTime: Infinity });
export const useRecommendation = (id: string | null) => useQuery({ ...recommendationQuery(id ?? ""), enabled: id !== null });

/** What the user decided, the newest first. */
export const decisionsQuery = (id: string) => queryOptions({ queryKey: recommendationKeys.decisions(id), queryFn: () => getDecisions(id) });
export const useDecisions = (id: string) => useQuery(decisionsQuery(id));

export function useRecordDecision(id: string) {
  const queryClient = useQueryClient();
  const queryKey = recommendationKeys.decisions(id);
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: RecordDecision; idempotencyKey: string }) => recordDecision(id, input, idempotencyKey),
    onSuccess: (recorded) => {
      queryClient.setQueryData<RecommendationDecision[]>(queryKey, (earlier = []) => [recorded, ...earlier.filter((decision) => decision.id !== recorded.id)]);
      // Another device may have decided meanwhile.
      void queryClient.invalidateQueries({ queryKey });
      // Putting it off plans a review, and deciding again drops it.
      void queryClient.invalidateQueries({ queryKey: reviewKeys.all });
    },
  });
}

const PAGE_SIZE = 20;

/** Newest first. A finished request adds one, so it is looked up again on every visit. */
export const recommendationHistoryQuery = (action?: RecommendationAction) =>
  infiniteQueryOptions({
    queryKey: recommendationKeys.history(action),
    queryFn: ({ pageParam }) => getRecommendationPage({ action, limit: PAGE_SIZE, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: ({ pageInfo }) => pageInfo.nextCursor ?? undefined,
    staleTime: 0,
  });
export const useRecommendationHistory = (action: RecommendationAction | undefined) => useInfiniteQuery({ ...recommendationHistoryQuery(action), placeholderData: keepPreviousData });

/** Null before the first one. Looked up again on every visit, like the history. */
export const latestRecommendationQuery =
  queryOptions({ queryKey: recommendationKeys.latest, queryFn: async () => (await getRecommendationPage({ limit: 1 })).items[0] ?? null, staleTime: 0 });
export const useLatestRecommendation = () => usePageQuery(latestRecommendationQuery);

/** The first thing to do is to complete the profile, so the message comes together with what is missing. */
function refreshProfile(queryClient: QueryClient, error: unknown) {
  if (!(error instanceof IunoApiError) || error.code !== "PROFILE_INCOMPLETE") return;
  return Promise.all([onboardingKeys.progress, riskProfileKeys.current].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

export function useRequestRecommendation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: CreateRecommendationRequest; idempotencyKey: string }) => requestRecommendation(input, idempotencyKey),
    onSuccess: (job) => queryClient.setQueryData(recommendationKeys.job(job.id), job),
    onError: (error) => refreshProfile(queryClient, error),
  });
}

export function useCancelRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, idempotencyKey }: { id: string; idempotencyKey: string }) => cancelRecommendationJob(id, idempotencyKey),
    // It may have been over already; then this says how it ended.
    onSuccess: (job) => queryClient.setQueryData(recommendationKeys.job(job.id), job),
  });
}

export function useRetryRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, idempotencyKey }: { id: string; idempotencyKey: string }) => retryRecommendationJob(id, idempotencyKey),
    onSuccess: (job) => queryClient.setQueryData(recommendationKeys.job(job.id), job),
    onError: (error) => refreshProfile(queryClient, error),
  });
}

/** Only this visit knows them; nothing is asked from the API. */
export const useWatchedJobs = () => useQuery<readonly string[]>({ queryKey: recommendationKeys.watched, queryFn: skipToken });

const changeWatched = (queryClient: QueryClient, change: (ids: readonly string[]) => readonly string[]) =>
  queryClient.setQueryData<readonly string[]>(recommendationKeys.watched, (ids = []) => change(ids));
export const unwatchJob = (queryClient: QueryClient, id: string) => changeWatched(queryClient, (ids) => ids.filter((other) => other !== id));

/** While a page shows this job, nothing else has to follow it. When the user leaves before it is over, something else does. */
export function useWatchAfterLeaving(id: string) {
  const queryClient = useQueryClient();
  useEffect(() => {
    unwatchJob(queryClient, id);
    return () => {
      if (isRunning(queryClient.getQueryData<RecommendationJob>(recommendationKeys.job(id)))) changeWatched(queryClient, (ids) => [...ids, id]);
    };
  }, [queryClient, id]);
}

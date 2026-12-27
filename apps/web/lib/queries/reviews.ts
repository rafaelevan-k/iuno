import type { CompleteOutcomeReview, OutcomeReview, OutcomeReviewStatus, PostponeOutcomeReview } from "@iuno/contracts";
import { queryOptions, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { completeReview, getDecisionQuality, getReview, getReviewPage, postponeReview } from "@/lib/api/reviews";
import { refreshJournal, reviewKeys } from "./journal-keys";
import { usePageQuery } from "./use-page-query";

const PAGE_SIZE = 20;

/** Of what is open, the one that is due first comes first. Of what is completed, the last one. */
export const useReviews = (status: OutcomeReviewStatus) =>
  useInfiniteQuery({
    queryKey: reviewKeys.list(status),
    queryFn: ({ pageParam }) => getReviewPage({ status, limit: PAGE_SIZE, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: ({ pageInfo }) => pageInfo.nextCursor ?? undefined,
  });

export const useReview = (id: string) => useQuery({ queryKey: reviewKeys.one(id), queryFn: () => getReview(id) });

/** Also tells how many reviews are due. */
export const decisionQualityQuery = queryOptions({ queryKey: reviewKeys.quality, queryFn: getDecisionQuality });
export const useDecisionQuality = () => usePageQuery(decisionQualityQuery);

/** One key per intended change: keep it when sending the same change again. */
type Keyed<Input> = { review: Pick<OutcomeReview, "id" | "version">; input: Input; idempotencyKey: string };

export function useCompleteReview() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ review, input, idempotencyKey }: Keyed<CompleteOutcomeReview>) => completeReview(review, input, idempotencyKey),
    // After a failure too: what is on screen may be outdated.
    onSettled: () => refreshJournal(queryClient),
  });
}

export function usePostponeReview() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ review, input, idempotencyKey }: Keyed<PostponeOutcomeReview>) => postponeReview(review, input, idempotencyKey),
    onSettled: () => refreshJournal(queryClient),
  });
}

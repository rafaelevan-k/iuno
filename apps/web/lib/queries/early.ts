import type { QueryClient } from "@tanstack/react-query";
import { hasEarlyRequests } from "@/lib/api/early";
import { goalsQuery } from "./goals";
import { onboardingQuery } from "./onboarding";
import { FIRST_PERIOD, performanceQuery, summaryQuery } from "./portfolio";
import { accountQuery } from "./session";

/** Takes the answers that the HTML of the Dashboard asked for. A page that shows them uses `usePageQuery`. */
export function takeEarlyAnswers(client: QueryClient) {
  if (!hasEarlyRequests()) return;
  void client.prefetchQuery(accountQuery);
  void client.prefetchQuery(onboardingQuery);
  void client.prefetchQuery(summaryQuery);
  void client.prefetchQuery(goalsQuery);
  void client.prefetchQuery(performanceQuery(FIRST_PERIOD));
}

/**
 * What the top of the Dashboard shows, asked for while the scripts are still on
 * their way: on a phone they take longer than the answers. A script in the
 * HTML starts the requests, `QueryProvider` takes the answers, and by the time
 * React gets to the page they are there. `features/dashboard/early.test.tsx`
 * fails when the page asks for something else.
 */
export const DASHBOARD_FIRST = ["/auth/get-session", "/v1/onboarding", "/v1/portfolio/summary", "/v1/goals?limit=100", "/v1/portfolio/performance?period=3m"] as const;

type EarlyRequest = { traceId: string | undefined; startedAt: number; answer: Promise<Response> };
declare global { interface Window { iunoEarly?: Record<string, EarlyRequest> | undefined } }

export const ACCEPT = "application/json, application/problem+json";
export const TIMEOUT_MS = 15_000;

/** The same request as in `apiRequest`, which also handles what goes wrong. */
export const earlyRequests = (paths: readonly string[]) => `(function(){var all=window.iunoEarly={};${JSON.stringify(paths)}.forEach(function(path){\
var id=crypto.randomUUID?crypto.randomUUID():undefined,headers={Accept:${JSON.stringify(ACCEPT)}};if(id)headers["X-Request-Id"]=id;\
var answer=fetch("/api"+path,{headers:headers,cache:"no-store",signal:AbortSignal.timeout(${TIMEOUT_MS})});answer.catch(function(){});\
all[path]={traceId:id,startedAt:Date.now(),answer:answer}})})()`;

export const hasEarlyRequests = () => typeof window !== "undefined" && window.iunoEarly !== undefined;

/** Each answer is used once: whoever asks again wants to know what is true by then. */
export function takeEarly(path: string): EarlyRequest | undefined {
  const request = hasEarlyRequests() ? window.iunoEarly?.[path] : undefined;
  if (request === undefined) return undefined;
  delete window.iunoEarly![path];
  return Date.now() - request.startedAt < TIMEOUT_MS ? request : undefined;
}

/** After a change, nothing that was asked before it is true. */
export function forgetEarly() {
  if (hasEarlyRequests()) window.iunoEarly = undefined;
}

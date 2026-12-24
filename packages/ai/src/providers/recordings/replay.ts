export type Recording = Readonly<{ status: number; headers?: Record<string, string>; body: unknown }>;

/** What can happen to a request at any provider. */
export const SITUATIONS = ["answered", "refused", "truncated", "notJson", "rateLimited", "quotaExhausted", "notAuthorized", "unavailable", "invalidRequest"] as const;
export type Situation = (typeof SITUATIONS)[number];

export type Sent = Readonly<{ url: string; headers: Headers; body: Record<string, unknown>; redirect: RequestInit["redirect"] }>;

/** Stands in for the network. Remembers what was sent, and never answers "silence". */
export function replay(recording: Recording | "silence") {
  const sent: Sent[] = [];
  const fetch: typeof globalThis.fetch = (url, init) => {
    sent.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(init?.body as string) as Record<string, unknown>, redirect: init?.redirect });
    if (recording === "silence") return new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("This operation was aborted", "AbortError")), { once: true });
    });
    const { status, headers, body } = recording;
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } }));
  };
  return { fetch, sent };
}

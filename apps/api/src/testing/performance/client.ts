import { randomUUID } from "node:crypto";

import { WEB_ORIGIN } from "../browser.js";

export type Options = {
  params?: Record<string, string>;
  query?: Record<string, string | string[]>;
  body?: unknown;
  /** Tells two questions to the same route apart. */
  note?: string;
  /** How long the whole answer takes depends on its size and on the network, such as for a file. */
  measureUntil?: "it begins" | "it is there";
};
/** Fails unless the answer is a success, because a refusal is quick and says nothing about the work. */
export type Call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", route: string, options?: Options) => Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- each caller knows what it asked for

export type Timing = { route: string; note: string | undefined; milliseconds: number; roundTrips: number };

type ClientOptions = {
  countRoundTrips?: () => number;
  onAnswer?: (timing: Timing) => void;
  /** Of the page that asks. */
  origin?: string;
  /** Where a route of the API is found at that address. */
  pathOf?: (route: string) => string;
};

/** One browser that sends its requests one by one, over a connection that stays open. */
export function createClient(address: string, { countRoundTrips = () => 0, onAnswer = () => undefined, origin = WEB_ORIGIN, pathOf = (route) => route }: ClientOptions = {}) {
  const cookies = new Map<string, string>();
  const cookieHeader = () => [...cookies].map((pair) => pair.join("=")).join("; ");
  const call: Call = async (method, route, { params = {}, query = {}, body, note, measureUntil = "it is there" } = {}) => {
    const url = new URL(address + pathOf(route).replace(/:(\w+)/g, (_, name: string) => {
      const value = params[name];
      if (value === undefined) throw new Error(`${method} ${route} needs :${name}`);
      return encodeURIComponent(value);
    }));
    for (const [name, values] of Object.entries(query)) for (const value of [values].flat()) url.searchParams.append(name, value);
    const headers: Record<string, string> = { Origin: origin, Cookie: cookieHeader() };
    if (method !== "GET") Object.assign(headers, { "Idempotency-Key": randomUUID(), "Content-Type": "application/json" });
    // Whatever was asked for since the last answer belongs to that one.
    countRoundTrips();
    const startedAt = performance.now();
    const response = await fetch(url, { method, headers, ...(method !== "GET" && { body: JSON.stringify(body ?? {}) }) });
    const beganAt = performance.now();
    const text = await response.text();
    const milliseconds = (measureUntil === "it begins" ? beganAt : performance.now()) - startedAt;
    if (!response.ok) throw new Error(`${method} ${url.pathname}${url.search} answered ${response.status}: ${text.slice(0, 500)}`);
    for (const cookie of response.headers.getSetCookie()) {
      const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
      cookies.set(name, value);
    }
    onAnswer({ route: `${method} ${route}`, note, milliseconds, roundTrips: countRoundTrips() });
    return response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text;
  };
  return { call, cookieHeader };
}

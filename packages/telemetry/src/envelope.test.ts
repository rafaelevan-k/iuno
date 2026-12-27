import { describe, expect, it } from "vitest";

import { filterEnvelope } from "./envelope.js";
import { findSecrets, SECRETS } from "./testing/secrets.js";

const id = "0123456789abcdef0123456789abcdef";
const everything = { ...SECRETS, list: Object.values(SECRETS), nested: { ...SECRETS } };
const attributes = Object.fromEntries(Object.entries(SECRETS).flatMap(([kind, value]) => [[kind, { value, type: "string" }], [`sentry.${kind}`, { value, type: "string" }]]));

describe("what is sent to Sentry", () => {
  it("keeps what is needed to find an error", () => {
    const frame = { filename: "/srv/iuno/apps/api/dist/jobs/jobs.js", function: "Jobs.run", lineno: 12, colno: 3, in_app: true };
    const [, items] = filterEnvelope([{ event_id: id, sent_at: "2026-12-27T08:49:42.893Z", trace: { trace_id: id, transaction: "GET /v1/goals", sample_rate: "1" } }, [[{ type: "event" }, {
      event_id: id, timestamp: 1_798_361_382.89, level: "error", platform: "node", environment: "production", release: "a".repeat(40), exception: { values: [{ type: "TypeError", value: "x", stacktrace: { frames: [frame] }, mechanism: { handled: true, type: "generic" } }] },
      contexts: { trace: { trace_id: id, span_id: id.slice(16) } }, tags: { errorCode: "TIMEOUT", jobType: "create_recommendation" },
    }]]])!;
    expect(items).toEqual([[{ type: "event" }, {
      event_id: id, timestamp: 1_798_361_382.89, level: "error", platform: "node", environment: "production", release: "a".repeat(40), sdk: { settings: { infer_ip: "never" } },
      exception: { values: [{ type: "TypeError", stacktrace: { frames: [{ ...frame, filename: "apps/api/dist/jobs/jobs.js" }] }, mechanism: { handled: true, type: "generic" } }] },
      contexts: { trace: { trace_id: id, span_id: id.slice(16) } }, tags: { errorCode: "TIMEOUT", jobType: "create_recommendation" },
    }]]);
  });

  it("lets nothing through in any part of an error", () => {
    const event = {
      ...everything, event_id: SECRETS.income, message: SECRETS.journal, logentry: { message: SECRETS.journal, params: [SECRETS.income] }, transaction: SECRETS.search, server_name: SECRETS.name, level: SECRETS.name, platform: SECRETS.email, release: SECRETS.journal, environment: SECRETS.search,
      user: { email: SECRETS.email, username: SECRETS.name }, request: { url: `https://a/?q=${SECRETS.search}`, data: everything, cookies: everything, headers: everything, query_string: SECRETS.search },
      breadcrumbs: [{ message: SECRETS.journal, data: everything }], extra: everything, contexts: { trace: { ...everything, trace_id: SECRETS.income }, state: everything }, tags: { ...everything, errorCode: SECRETS.income, route: SECRETS.search },
      modules: everything, fingerprint: [SECRETS.journal], sdk: { name: SECRETS.name, version: SECRETS.price, packages: [everything] },
      exception: { values: [{ type: SECRETS.name, value: SECRETS.journal, module: SECRETS.search, mechanism: { type: SECRETS.journal, data: everything }, stacktrace: { frames: [{ filename: `/apps/${SECRETS.email}?${SECRETS.search}`, function: SECRETS.email, vars: everything, context_line: SECRETS.income, pre_context: [SECRETS.journal], module: SECRETS.name }] } }] },
    };
    const sent = filterEnvelope([{ ...everything, sdk: everything, trace: { ...everything, transaction: SECRETS.search, user_id: SECRETS.email } }, [[{ type: "event", ...everything, content_type: SECRETS.name }, event]]]);
    expect(sent).toBeDefined();
    expect(findSecrets(JSON.stringify(sent))).toEqual([]);
  });

  it("lets nothing through in a span or a metric", () => {
    const span = { ...everything, name: "ai_request", trace_id: id, status: SECRETS.journal, attributes: { ...attributes, "sentry.op": { value: SECRETS.email }, "sentry.segment.name": { value: SECRETS.search } }, links: [everything], events: [everything] };
    const metric = { ...everything, name: "ai.cost", type: "distribution", unit: SECRETS.name, value: SECRETS.income, attributes };
    const sent = filterEnvelope([{}, [[{ type: "span", item_count: 1 }, { version: 2, ...everything, items: [span] }], [{ type: "trace_metric", item_count: 1 }, { version: 2, items: [metric] }]]])!;
    expect(sent[1].map(([{ type, item_count: count }]) => [type, count])).toEqual([["span", 1], ["trace_metric", 1]]);
    expect(findSecrets(JSON.stringify(sent))).toEqual([]);
  });

  it("leaves out spans and metrics that Iuno did not name itself", () => {
    const items = [{ name: `SELECT * FROM goals WHERE name = '${SECRETS.goal}'` }, { name: "db.query" }, { name: "GET /v1/goals/:goalId" }, { name: `GET /v1/goals?search=${SECRETS.goal}` }];
    const sent = filterEnvelope([{}, [[{ type: "span", item_count: 4 }, { version: 2, items }], [{ type: "trace_metric", item_count: 1 }, { version: 2, items: [{ name: SECRETS.goal, value: 1 }] }]]]);
    expect(sent?.[1]).toEqual([[{ type: "span", item_count: 1 }, { version: 2, ingest_settings: { infer_ip: "never", infer_user_agent: "never" }, items: [{ name: "GET /v1/goals/:goalId", attributes: {} }] }]]);
  });

  it.each(["log", "attachment", "replay_event", "replay_recording", "feedback", "user_report", "session", "sessions", "profile", "check_in", "client_report", "raw_security", "something_new", "constructor", undefined])("does not send a %s", (type) => {
    expect(filterEnvelope([{}, [[{ type }, { ...everything }], [{ type }, SECRETS.journal]]])).toBeUndefined();
  });
});

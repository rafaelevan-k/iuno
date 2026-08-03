import { describe, expect, it } from "vitest";

import {
  serializeHttpError,
  serializeHttpRequest,
  serializeHttpResponse,
} from "./request-logging.js";

describe("minimal HTTP log serializers", () => {
  it("drops query strings, headers, and request bodies", () => {
    const serialized = serializeHttpRequest({
      id: "request-id",
      method: "POST",
      url: "/v1/profile?income=secret",
      headers: { authorization: "Bearer secret" },
      body: { income: "secret" },
    });

    expect(serialized).toEqual({
      id: "request-id",
      method: "POST",
      path: "/v1/profile",
    });
    expect(serialized).not.toHaveProperty("headers");
    expect(serialized).not.toHaveProperty("body");
  });

  it("logs only safe response and error metadata", () => {
    expect(
      serializeHttpResponse({
        statusCode: 500,
        headers: { "set-cookie": "secret" },
      }),
    ).toEqual({ statusCode: 500 });
    expect(
      serializeHttpError({
        name: "ApiError",
        code: "INTERNAL_SERVER_ERROR",
        message: "sensitive implementation detail",
        stack: "sensitive stack",
      }),
    ).toEqual({
      type: "ApiError",
      code: "INTERNAL_SERVER_ERROR",
    });
  });
});

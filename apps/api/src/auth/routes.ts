import { PROBLEM_CODES } from "@iuno/contracts";
import { toNodeHandler } from "better-auth/node";
import { Router, text, type RequestHandler } from "express";

import { ApiError } from "../http/errors.js";
import { AUTH_BASE_PATH, CLIENT_IP_HEADER, type Auth } from "./auth.js";

/** Far more than a passkey needs. Better Auth itself would read any amount, from anybody. */
const readBody = text({ type: () => true, limit: "64kb", inflate: false });

/** Mount before any other body parser: Better Auth takes the text as it was sent. */
export function createAuthRouter(limit: RequestHandler, auth?: Pick<Auth, "handler">) {
  const router = Router();
  const handle = auth === undefined ? undefined : toNodeHandler(auth);

  router.all(`${AUTH_BASE_PATH}/*path`, limit, readBody, async (request, response) => {
    if (handle === undefined) {
      throw new ApiError(
        PROBLEM_CODES.serviceUnavailable,
        "Sign-in is not configured for this process.",
      );
    }
    // Express resolves the address according to TRUST_PROXY.
    request.headers[CLIENT_IP_HEADER] = request.ip ?? "";
    response.setHeader("Cache-Control", "no-store");
    await handle(request, response);
  });

  return router;
}

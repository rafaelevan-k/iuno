import { PROBLEM_CODES } from "@iuno/contracts";
import { toNodeHandler } from "better-auth/node";
import { Router, type RequestHandler } from "express";

import { ApiError } from "../http/errors.js";
import { AUTH_BASE_PATH, CLIENT_IP_HEADER, type Auth } from "./auth.js";

/** Mount before any body parser: Better Auth reads the request stream itself. */
export function createAuthRouter(limit: RequestHandler, auth?: Pick<Auth, "handler">) {
  const router = Router();
  const handle = auth === undefined ? undefined : toNodeHandler(auth);

  router.all(`${AUTH_BASE_PATH}/*path`, limit, async (request, response) => {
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

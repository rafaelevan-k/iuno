import { PROBLEM_CODES } from "@iuno/contracts";
import type { Request, RequestHandler, Response } from "express";

import { ApiError } from "./errors.js";

/** A sign-in within this time counts as recent. */
const RECENT_AUTH_MS = 10 * 60_000;
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export type SignedInUser = {
  /** The owner of the financial data, not the ID of the sign-in account. */
  id: string;
  sessionId: string;
  signedInAt: Date;
};

/** Resolves to undefined without a valid session. May renew the session cookie. */
export type Authenticate = (
  request: Request,
  response: Response,
) => Promise<SignedInUser | undefined>;

export const isSafeMethod = (method: string) => SAFE_METHODS.has(method);

export function findSignedInUser(response: Response): SignedInUser | undefined {
  return response.locals.signedInUser as SignedInUser | undefined;
}

export function getSignedInUser(response: Response): SignedInUser {
  const user = findSignedInUser(response);
  if (user === undefined) throw new ApiError(PROBLEM_CODES.authenticationRequired);
  return user;
}

/** Looks the user up without refusing anyone, so rate limits can count per user. */
export function identifyUser(authenticate?: Authenticate): RequestHandler {
  return async (request, response, next) => {
    if (authenticate === undefined) {
      throw new ApiError(PROBLEM_CODES.serviceUnavailable, "Sign-in is not configured for this process.");
    }
    response.locals.signedInUser = await authenticate(request, response);
    next();
  };
}

export const requireSession: RequestHandler = (_request, response, next) => {
  getSignedInUser(response);
  next();
};

/** Whether `requireRecentAuth` would refuse. */
export const needsRecentAuth = (response: Response) => Date.now() - getSignedInUser(response).signedInAt.getTime() > RECENT_AUTH_MS;

/**
 * For actions such as exporting or deleting everything, so an unattended device
 * is not enough. The client has to sign in again to continue.
 */
export const requireRecentAuth: RequestHandler = (_request, response, next) => {
  if (needsRecentAuth(response)) throw new ApiError(PROBLEM_CODES.reauthenticationRequired);
  next();
};

/**
 * Stops another site from changing data with the user's cookie. Browsers always
 * send at least one of these headers with a change, so having neither is refused.
 */
export function requireTrustedOrigin(origins: readonly string[]): RequestHandler {
  return (request, _response, next) => {
    const origin = request.get("Origin");
    const trusted =
      isSafeMethod(request.method) ||
      (origin === undefined
        ? request.get("Sec-Fetch-Site") === "same-origin"
        : origins.includes(origin));
    if (!trusted) throw new ApiError(PROBLEM_CODES.corsOriginDenied);
    next();
  };
}

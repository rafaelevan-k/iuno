import type { AuthConfig } from "@iuno/config";
import { findUserIdByAccount, type IunoDatabase } from "@iuno/db";
import { isAPIError } from "better-auth/api";
import { fromNodeHeaders } from "better-auth/node";

import type { Authenticate } from "../http/session.js";
import type { Auth } from "./auth.js";

/** Turns the session cookie into the user whose data the request may reach. */
export function createAuthenticator({ auth, db, ownerEmail }: {
  auth: Pick<Auth, "api">;
  db: IunoDatabase;
  ownerEmail: AuthConfig["ownerEmail"];
}): Authenticate {
  return async (request, response) => {
    const result = await auth.api
      .getSession({ headers: fromNodeHeaders(request.headers), returnHeaders: true })
      .catch((error: unknown) => {
        // The session was revoked while it was being renewed.
        if (isAPIError(error) && error.statusCode === 401) return undefined;
        throw error;
      });
    if (result === undefined) return undefined;

    // An active session is renewed; without this the cookie would still expire.
    for (const cookie of result.headers.getSetCookie()) response.append("Set-Cookie", cookie);

    const { response: session } = result;
    // Changing IUNO_OWNER_EMAIL also ends the sessions of the earlier owner.
    if (session === null || session.user.email !== ownerEmail) return undefined;

    const id = await findUserIdByAccount(db, session.user.id);
    return id === undefined ? undefined : { id, sessionId: session.session.id, signedInAt: session.session.createdAt };
  };
}

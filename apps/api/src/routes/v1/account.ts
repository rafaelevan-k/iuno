import type { CurrentAccountDeletion } from "@iuno/contracts";
import { Router } from "express";

import { idempotentMutation } from "../../http/idempotency.js";
import { needsRecentAuth, requireRecentAuth } from "../../http/session.js";
import { getUserServices } from "../../http/user-services.js";

/** Mount behind `requireSession` and `provideUserServices`. */
export function createAccountRouter() {
  const router = Router();

  router.delete(
    "/account",
    requireRecentAuth,
    idempotentMutation(async (_request, response, context) => ({ status: 202, body: await getUserServices(response).accountDeletion.request(context) })),
  );

  router.get("/account/deletion", async (_request, response) => {
    response.status(200).set("Cache-Control", "no-store").json({
      deletion: await getUserServices(response).accountDeletion.current(),
      needsSignIn: needsRecentAuth(response),
    } satisfies CurrentAccountDeletion);
  });

  router.delete(
    "/account/deletion",
    idempotentMutation(async (_request, response, context) => {
      await getUserServices(response).accountDeletion.cancel(context);
      return { status: 204 };
    }),
  );

  return router;
}

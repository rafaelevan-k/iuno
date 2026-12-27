import type { VapidConfig } from "@iuno/config";
import type { PushMessage } from "@iuno/contracts";
import type { PushSubscriptionRow } from "@iuno/db";
import { generateRequestDetails } from "web-push";

import { JobError } from "../jobs/job.js";

/** `gone` when the push service does not know the browser any more. Fails with a JobError when it was not accepted. */
export type SendPush = (subscription: Pick<PushSubscriptionRow, "endpoint" | "p256dh" | "auth">, message: PushMessage, signal?: AbortSignal) => Promise<"sent" | "gone">;

/** A device that stays off for longer finds its notifications in the app. */
const KEEP_FOR_SECONDS = 24 * 60 * 60;
const ANSWER_WITHIN_MS = 15_000;

/** Encrypts each message for the browser that gets it, so the push service in between cannot read it. */
export function createPushSender({ publicKey, privateKey, subject }: VapidConfig, request: typeof fetch = fetch): SendPush {
  return async ({ endpoint, p256dh, auth }, { category, notificationId }, signal) => {
    // Written out, so that nothing else can come along.
    const message: PushMessage = { category, notificationId };
    const { method, headers, body } = generateRequestDetails({ endpoint, keys: { p256dh, auth } }, JSON.stringify(message), {
      vapidDetails: { subject, publicKey, privateKey }, TTL: KEEP_FOR_SECONDS, contentEncoding: "aes128gcm",
    });
    const deadline = AbortSignal.timeout(ANSWER_WITHIN_MS);
    let status: number;
    try {
      // A redirect could lead to an address that was not checked.
      const response = await request(endpoint, { method, headers: headers as Record<string, string>, body: new Uint8Array(body ?? []), redirect: "error", signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
      status = response.status;
      await response.body?.cancel();
    } catch (cause) {
      throw new JobError("PUSH_UNREACHABLE", { cause });
    }
    if (status >= 200 && status < 300) return "sent";
    if (status === 404 || status === 410) return "gone";
    if (status === 429 || status >= 500) throw new JobError("PUSH_UNAVAILABLE");
    // Such as a subscription that was made for another key of this server.
    throw new JobError("PUSH_REFUSED", { retry: false });
  };
}

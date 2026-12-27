import { forgetSnapshots } from "@/lib/offline/store";
import { signOut } from "./client";
import { leaveFor } from "./leave";
import { loginPath } from "./redirect";

/** Leads back to `next` with a new session. Changes that are still to be sent stay on this device. */
export async function signInAgain(next: string) {
  await signOut();
  await forgetSnapshots();
  leaveFor(loginPath(next, { again: true }));
}

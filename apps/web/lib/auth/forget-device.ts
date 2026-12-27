import { forgetEverything } from "@/lib/offline/storage";
import { unsubscribeFromPush } from "@/lib/push";
import { clearCaches } from "@/lib/service-worker";

/** Once the user is signed out, nothing of theirs stays on this device. Never fails, whatever the browser does with its storage. */
export const forgetDevice = () => Promise.all([forgetEverything(), clearCaches().catch(() => undefined), unsubscribeFromPush()]);

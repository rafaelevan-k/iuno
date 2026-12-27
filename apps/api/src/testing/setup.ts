import { beforeEach } from "vitest";

import { captureLog, forgetLog } from "./log.js";

await captureLog();
beforeEach(forgetLog);

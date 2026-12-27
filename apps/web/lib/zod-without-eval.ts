import { config } from "zod";

// Zod compiles its checks with `new Function`, which the content security policy refuses. This has to run before the
// first schema is made, so `instrumentation-client.ts` imports it before anything else.
config({ jitless: true });

import "@/lib/zod-without-eval";
import { watchHistory } from "@/lib/history-guard";
import { pageOpens } from "@/lib/page-opening";
import { watchErrors } from "@/lib/telemetry";

watchHistory();
watchErrors();

export const onRouterTransitionStart = pageOpens;

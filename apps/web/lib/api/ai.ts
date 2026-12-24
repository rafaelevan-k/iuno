import { AiUsageSchema } from "@iuno/contracts";
import { apiRequest } from "./client";

/** The budget of this month, and whether AI may be asked now. */
export const getAiUsage = () => apiRequest("/v1/ai/usage", AiUsageSchema);

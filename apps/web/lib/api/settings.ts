import { SettingsSchema } from "@iuno/contracts";
import { apiRequest } from "./client";

export const getSettings = () => apiRequest("/v1/settings", SettingsSchema);

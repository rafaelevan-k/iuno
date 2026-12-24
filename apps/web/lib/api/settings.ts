import { ReplaceSettingsSchema, SettingsSchema, type Settings } from "@iuno/contracts";
import { apiRequest, mutationHeaders } from "./client";

export const getSettings = () => apiRequest("/v1/settings", SettingsSchema);

/** Without what the API keeps itself. */
const ChangeableSchema = ReplaceSettingsSchema.strip();

/** Replaces all of them, unless they were changed since `settings` was read. */
export const saveSettings = (settings: Settings, idempotencyKey: string) =>
  apiRequest("/v1/settings", SettingsSchema, { method: "PUT", headers: mutationHeaders(idempotencyKey, settings.version), body: JSON.stringify(ChangeableSchema.parse(settings)) });

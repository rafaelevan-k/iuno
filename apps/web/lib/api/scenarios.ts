import { ScenarioOptionsSchema, ScenarioResultSchema, type ScenarioParameters } from "@iuno/contracts";
import { apiRequest } from "./client";

const SCENARIOS = "/v1/scenarios";

export const getScenarioOptions = () => apiRequest(SCENARIOS, ScenarioOptionsSchema);

/** Calculates what the change would do. Nothing is stored. */
export const runScenario = (parameters: ScenarioParameters) =>
  apiRequest(SCENARIOS, ScenarioResultSchema, { method: "POST", body: JSON.stringify(parameters) });

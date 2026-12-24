import { ScenarioPresetSchema, type ScenarioParameters, type ScenarioPreset } from "@iuno/contracts";
import { NO_CHANGE, toForm, type ScenarioForm } from "./scenario-values";

export const SCENARIOS_PAGE = "/portfolio/scenarios";

/** What stands for each parameter in the address. */
const NAMES: Record<keyof ScenarioParameters, string> = { rateChange: "rate", marketDropPercent: "market", incomeDropPercent: "income", incomeDropMonths: "months", contributionChangePercent: "contribution" };
const PARAMETERS = Object.entries(NAMES) as [keyof ScenarioParameters, string][];

export const CUSTOM = "custom";
export type ScenarioChoice = ScenarioPreset["id"] | typeof CUSTOM;

/** The form keeps what cannot be used, so that it can say what is wrong with it. */
export function readScenarioAddress(address: { get(name: string): string | null }): { choice: ScenarioChoice | null; form: ScenarioForm } {
  const named = address.get("scenario");
  const form = toForm(NO_CHANGE);
  for (const [parameter, name] of PARAMETERS) form[parameter] = address.get(name)?.replace(".", ",") ?? form[parameter];
  return { choice: named === CUSTOM ? CUSTOM : ScenarioPresetSchema.shape.id.safeParse(named).data ?? null, form };
}

/** A ready-made scenario needs only its name; one of one's own also says what changes. */
export function writeScenario({ searchParams }: URL, choice: ScenarioChoice, parameters: ScenarioParameters) {
  searchParams.set("scenario", choice);
  for (const [parameter, name] of PARAMETERS) {
    if (choice === CUSTOM && parameters[parameter] !== NO_CHANGE[parameter]) searchParams.set(name, String(parameters[parameter]));
    else searchParams.delete(name);
  }
}

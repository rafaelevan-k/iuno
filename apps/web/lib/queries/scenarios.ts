import type { ScenarioParameters } from "@iuno/contracts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getScenarioOptions, runScenario } from "@/lib/api/scenarios";

export const scenarioKeys = {
  all: ["scenarios"] as const,
  options: ["scenarios", "options"] as const,
  results: ["scenarios", "result"] as const,
  result: (parameters: ScenarioParameters | null) => ["scenarios", "result", parameters] as const,
};

export const useScenarioOptions = () => useQuery({ queryKey: scenarioKeys.options, queryFn: getScenarioOptions });

/**
 * Pass `null` while there is nothing to calculate. The last result stays until
 * the next one is there. It depends on almost everything that the user records,
 * so it is calculated again each time the page opens.
 */
export const useScenario = (parameters: ScenarioParameters | null) =>
  useQuery({ queryKey: scenarioKeys.result(parameters), queryFn: () => runScenario(parameters!), enabled: parameters !== null, placeholderData: keepPreviousData, staleTime: 0 });

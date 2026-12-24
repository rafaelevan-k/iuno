import type { BehaviorSignalRepository, BehaviorSignalRow, UserSettingsRepository } from "@iuno/db";

import type { BehaviorSignalType } from "@iuno/contracts";
import { readSettings } from "../profile/settings.js";

type Sources = { signals: Pick<BehaviorSignalRepository, "listOpen">; settings: Pick<UserSettingsRepository, "get"> };

/** The signals that may change anything. What was switched off stops at once, before the next detection ends it. */
export async function listSignalsInForce({ signals, settings }: Sources): Promise<(BehaviorSignalRow & { signalType: BehaviorSignalType })[]> {
  const { behaviorSignals: switches } = await readSettings(settings);
  return (await signals.listOpen()).filter((row): row is BehaviorSignalRow & { signalType: BehaviorSignalType } => switches[row.signalType as BehaviorSignalType]);
}

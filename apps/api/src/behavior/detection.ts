import type { AssetClass } from "@iuno/contracts";
import {
  BehaviorSignalRepository,
  DecisionRepository,
  FinancialProfileRepository,
  JournalRepository,
  PortfolioRepository,
  PriceRepository,
  RiskAssessmentRepository,
  UserSettingsRepository,
  type BehaviorSignalFinding,
  type IunoDatabase,
  type PortfolioTransactionRow,
} from "@iuno/db";
import { BEHAVIOR_FORMULA_VERSION, BEHAVIOR_RULES, BEHAVIOR_SIGNAL_TYPES, detectBehavior, type BehaviorData, type BehaviorFinding, type BehaviorSignalType } from "@iuno/domain/behavior";
import { monthlySurplus } from "@iuno/domain/profile";

import { canonicalJson } from "../canonical-json.js";
import { toUnitActions } from "../instruments/corporate-actions.js";
import { byInstrument, toDailyPrices } from "../instruments/metrics.js";
import { factsOf } from "../instruments/service.js";
import { jakartaDateOf, startOfJakartaDate } from "../jakarta-time.js";
import type { JournalCipher } from "../journal/cipher.js";
import { moneyToMinor } from "../portfolio/amounts.js";
import { asCostBasisTransaction } from "../portfolio/sales-covered.js";
import { readSettings } from "../profile/settings.js";
import { MissingKeyError } from "../text-cipher.js";

const DAY_MS = 86_400_000;
/** Trades of the last year are compared with the year before each of them, and a price may be some days old. */
const PRICE_HISTORY_DAYS = BEHAVIOR_RULES.recency_bias.windowDays + BEHAVIOR_RULES.recency_bias.compareDays + 30;
/** Evidence that is deleted longer than this could not count any more anyway. */
export const DELETED_SIGNAL_DAYS = 400;

type Options = { traceId: string; journalCipher: JournalCipher | undefined; now?: Date | undefined };

/**
 * Looks at everything that the user did and brings the signals up to date: what
 * is found starts or goes on, and what has too little evidence now is over.
 * Nothing is written when nothing changed.
 */
export async function updateBehaviorSignals(db: IunoDatabase, userId: string, { traceId, journalCipher, now = new Date() }: Options): Promise<void> {
  await new BehaviorSignalRepository(db, userId).withBehaviorTransaction({ traceId, actorType: "system" }, async (signals, transaction) => {
    const { behaviorSignals: isOn } = await readSettings(new UserSettingsRepository(transaction, userId));
    const open = new Map((await signals.listOpen()).map((signal) => [signal.signalType, signal]));
    const found: ReadonlyMap<BehaviorSignalType, BehaviorFinding> = BEHAVIOR_SIGNAL_TYPES.some((type) => isOn[type])
      ? detectBehavior(await readBehaviorData(transaction, userId, { journalCipher, now }), Object.fromEntries(await signals.listLeftOutKeys()))
      : new Map();

    // One after the other, because a transaction has a single connection.
    for (const type of BEHAVIOR_SIGNAL_TYPES) {
      const finding = isOn[type] ? found.get(type) : undefined;
      const present = open.get(type);
      if (finding === undefined) {
        if (present !== undefined) await signals.end([present.id]);
        continue;
      }
      const record = toFindingRow(finding);
      if (present === undefined) {
        await signals.open(type, record);
        continue;
      }
      const isNews = inAnyOrder(present.evidenceReferences) !== inAnyOrder(record.evidenceReferences);
      const isSame = canonicalJson(present.evidenceReferences) === canonicalJson(record.evidenceReferences) && present.considered === record.considered && Number(present.confidence) === finding.confidence && present.formulaVersion === record.formulaVersion;
      if (!isSame) await signals.refresh(present.id, record, { isNews });
    }
  });
}

/** A correction that is taken back puts evidence last, which is nothing new to the user. */
const inAnyOrder = (evidence: BehaviorSignalFinding["evidenceReferences"]) => evidence.map(canonicalJson).sort().join();

export const toFindingRow = ({ evidence, considered, confidence }: BehaviorFinding): BehaviorSignalFinding =>
  ({ evidenceReferences: evidence.map((item) => ({ ...item })), considered, confidence: String(confidence), formulaVersion: BEHAVIOR_FORMULA_VERSION });

async function readBehaviorData(transaction: IunoDatabase, userId: string, { journalCipher, now }: { journalCipher: JournalCipher | undefined; now: Date }): Promise<BehaviorData> {
  const portfolio = new PortfolioRepository(transaction, userId);
  const rows = await portfolio.listActiveLedger(now);
  const corporateActions = (await portfolio.listCorporateActions()).filter(({ effectiveDate }) => startOfJakartaDate(effectiveDate) <= now);
  const unitActions = toUnitActions(corporateActions);
  const trades = rows.flatMap((row) => {
    const trade = asCostBasisTransaction(row, row.id);
    return trade === null ? [] : [{ ...trade, date: jakartaDateOf(row.occurredAt), recommendationId: row.recommendationId }];
  });

  const instruments = new Map(rows.flatMap(({ instrument }) => instrument === null ? [] : [[instrument.id, instrument]]));

  const since = new Date(now.getTime() - BEHAVIOR_RULES.recency_bias.windowDays * DAY_MS);
  const recentIds = [...new Set(trades.filter(({ occurredAt }) => Date.parse(occurredAt) >= since.getTime() - DAY_MS).map(({ instrumentId }) => instrumentId))];
  const priceRows = byInstrument(await new PriceRepository(transaction, userId).listUnitPrices(recentIds, new Date(now.getTime() - PRICE_HISTORY_DAYS * DAY_MS)));

  const entries = journalCipher === undefined ? [] : await new JournalRepository(transaction, userId).listEmotions();
  const decisions = await new DecisionRepository(transaction, userId).listAcceptedWithEmotion();
  const baseline = await new FinancialProfileRepository(transaction, userId).getLatest();
  const assessment = await new RiskAssessmentRepository(transaction, userId).getLatest();

  return {
    today: jakartaDateOf(now),
    trades,
    unitActions,
    instruments: new Map([...instruments].map(([id, instrument]) => [id, { assetClass: instrument.assetClass as AssetClass, riskLevel: factsOf(instrument).riskLevel }])),
    prices: new Map(recentIds.map((id) => [id, toDailyPrices(id, (priceRows.get(id) ?? []).filter(({ asOf }) => asOf <= now), unitActions, now)])),
    // Without a key nothing can be written down either, so a missing thesis would tell nothing.
    journal: journalCipher === undefined ? null : entries.map(({ id, instrumentId, transactionId, createdAt, ...sealed }) =>
      ({ id, instrumentId, transactionId, date: jakartaDateOf(createdAt), emotion: openEmotion(journalCipher, { id, userId, ...sealed }) })),
    decisions,
    deposits: rows.filter(isDeposit).map(({ occurredAt, cashAmount }) => ({ occurredAt: occurredAt.toISOString(), date: jakartaDateOf(occurredAt), amountMinor: moneyToMinor(cashAmount) })),
    // From when it was written down, because that is when the user looked at it, even if it was in effect before.
    baseline: baseline === undefined ? null : {
      since: baseline.recordedAt,
      budgetMinor: moneyToMinor(baseline.investableBudget),
      remainingCashMinor: monthlySurplus({ monthlyIncomeMinor: moneyToMinor(baseline.monthlyIncome), monthlyExpensesMinor: moneyToMinor(baseline.monthlyExpenses) }),
    },
    assessment: assessment === undefined ? null : { since: assessment.recordedAt, maxInstrumentRiskLevel: assessment.maxInstrumentRiskLevel },
  };
}

const isDeposit = ({ type }: Pick<PortfolioTransactionRow, "type">) => type === "cash_deposit" || type === "cash_withdrawal";

/** Null as well when its key is not there any more; the entry still tells that something was written down. */
function openEmotion(cipher: JournalCipher, entry: Parameters<JournalCipher["openEmotion"]>[0]): string | null {
  try {
    return cipher.openEmotion(entry);
  } catch (error) {
    if (error instanceof MissingKeyError) return null;
    throw error;
  }
}

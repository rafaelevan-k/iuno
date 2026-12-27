import {
  PROBLEM_CODES,
  type AssetClass,
  type CorporateAction,
  type CorporateActionList,
  type CorporateActionType,
  type FractionRule,
  type RecordCorporateAction,
} from "@iuno/contracts";
import type { CorporateActionRecord, CorporateActionRepository, CorporateActionRow } from "@iuno/db";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { UNIT_PRICE_FRACTION_DIGITS, type UnitAction } from "@iuno/domain/portfolio";

import { ApiError } from "../http/errors.js";
import type { MutationContext } from "../http/idempotency.js";
import { startOfJakartaDate } from "../jakarta-time.js";
import { assertSalesCovered } from "../portfolio/sales-covered.js";

type Trace = Pick<MutationContext, "traceId">;
type Actions = Pick<CorporateActionRepository, "findInstrument">;

const FUNDS: readonly AssetClass[] = ["money_market_fund", "bond_fund", "equity_fund"];
const APPLIES_TO: Readonly<Record<CorporateActionType, { classes: readonly AssetClass[]; name: string }>> = {
  stock_split: { classes: ["equity"], name: "saham" },
  reverse_split: { classes: ["equity"], name: "saham" },
  bonus_shares: { classes: ["equity"], name: "saham" },
  unit_distribution: { classes: FUNDS, name: "reksa dana" },
  bond_maturity: { classes: ["government_bond", "corporate_bond"], name: "obligasi" },
};

const inUnits = (value: string) => parseDecimal(value, UNIT_PRICE_FRACTION_DIGITS);
const canonical = (value: string | null) => value === null ? null : formatDecimal(inUnits(value), UNIT_PRICE_FRACTION_DIGITS);
const invalidField = (field: string, message: string) =>
  new ApiError(PROBLEM_CODES.validationError, message, [{ path: ["body", field], code: "custom", message }]);

/** What the calculations need to know; a maturity changes no units. */
export function toUnitActions(rows: readonly CorporateActionRow[]): UnitAction[] {
  return rows.flatMap(({ instrumentId, effectiveDate, unitsBefore, unitsAfter, fractionRule }) =>
    unitsBefore === null || unitsAfter === null ? [] : [{
      instrumentId,
      effectiveAt: startOfJakartaDate(effectiveDate).toISOString(),
      unitsBefore: inUnits(unitsBefore),
      unitsAfter: inUnits(unitsAfter),
      fractionRule: fractionRule as FractionRule,
    }]);
}

/** Two actions that do the same to the units. */
export const describeEffect = ({ type, effectiveDate, unitsBefore, unitsAfter, fractionRule, principalPerUnit }: CorporateActionRow): string =>
  JSON.stringify([type, effectiveDate, canonical(unitsBefore), canonical(unitsAfter), fractionRule, canonical(principalPerUnit)]);

const mapAction = (row: CorporateActionRow): CorporateAction => ({
  id: row.id,
  instrumentId: row.instrumentId,
  type: row.type as CorporateActionType,
  effectiveDate: row.effectiveDate,
  unitsBefore: canonical(row.unitsBefore),
  unitsAfter: canonical(row.unitsAfter),
  fractionRule: row.fractionRule as FractionRule | null,
  principalPerUnit: canonical(row.principalPerUnit),
  source: row.source,
  recordedAt: row.createdAt.toISOString(),
  cancelledAt: row.cancelledAt?.toISOString() ?? null,
});

function toRecord(instrumentId: string, input: RecordCorporateAction): CorporateActionRecord {
  const { type, effectiveDate, source } = input;
  const common = { instrumentId, type, effectiveDate, source };
  return input.type === "bond_maturity"
    ? { ...common, unitsBefore: null, unitsAfter: null, fractionRule: null, principalPerUnit: input.principalPerUnit }
    : { ...common, unitsBefore: input.unitsBefore, unitsAfter: input.unitsAfter, fractionRule: input.fractionRule, principalPerUnit: null };
}

export interface CorporateActionOperations {
  list(instrumentId: string): Promise<CorporateActionList>;
  record(instrumentId: string, input: RecordCorporateAction, context: Trace): Promise<CorporateAction>;
  cancel(instrumentId: string, actionId: string, context: Trace): Promise<void>;
}

/**
 * Nothing that follows from an action is stored: units, costs, and comparable
 * prices are calculated from the ledger each time. So one from the past counts
 * everywhere as soon as it is recorded, and stops counting once it is cancelled.
 */
export class CorporateActionService implements CorporateActionOperations {
  constructor(private readonly actions: CorporateActionRepository) {}

  async list(instrumentId: string) {
    const { id } = await this.findInstrument(this.actions, instrumentId);
    return { items: (await this.actions.list(id)).map(mapAction) };
  }

  async record(instrumentId: string, input: RecordCorporateAction, context: Trace) {
    return this.actions.withActionTransaction(context, async ({ actions, ledger }) => {
      const instrument = await this.findInstrument(actions, instrumentId);
      const { classes, name } = APPLIES_TO[input.type];
      if (!classes.includes(instrument.assetClass as AssetClass)) throw invalidField("type", `Aksi ini hanya untuk ${name}.`);
      const active = (await actions.list(instrument.id)).filter(({ cancelledAt }) => cancelledAt === null);
      const same = active.find(({ type, effectiveDate }) => type === input.type && (type === "bond_maturity" || effectiveDate === input.effectiveDate));
      if (same !== undefined) throw new ApiError(PROBLEM_CODES.portfolioConflict, "Aksi ini sudah tercatat. Batalkan dulu yang lama kalau datanya salah.");

      const added = await actions.add(toRecord(instrument.id, input));
      assertSalesCovered(
        await ledger.listActiveLedgerOf([instrument.id]),
        toUnitActions(await ledger.listCorporateActions([instrument.id])),
        "Dengan rasio ini, unit yang sudah tercatat terjual melebihi unit yang dimiliki. Periksa rasio, tanggal, dan penjualan sesudahnya.",
      );
      return mapAction(added);
    });
  }

  async cancel(instrumentId: string, actionId: string, context: Trace) {
    await this.actions.withActionTransaction(context, async ({ actions, ledger }) => {
      const instrument = await this.findInstrument(actions, instrumentId);
      const action = (await actions.list(instrument.id)).find(({ id }) => id === actionId);
      if (action === undefined) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Aksi korporasi tidak ditemukan.");
      if (action.cancelledAt !== null) return;
      await actions.cancel(action);
      assertSalesCovered(
        await ledger.listActiveLedgerOf([instrument.id]),
        toUnitActions(await ledger.listCorporateActions([instrument.id])),
        "Penjualan sesudah tanggal ini memakai unit dari aksi ini. Koreksi penjualannya dulu.",
      );
    });
  }

  private async findInstrument(actions: Actions, id: string) {
    const instrument = await actions.findInstrument(id);
    if (instrument === undefined) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Instrumen tidak ditemukan.");
    return instrument;
  }
}

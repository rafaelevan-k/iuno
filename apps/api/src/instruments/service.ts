import { randomUUID } from "node:crypto";

import {
  AssetClassSchema,
  FeeScheduleSchema,
  InstrumentFactSchema,
  LiquidityTermsSchema,
  PROBLEM_CODES,
  type AssetClass,
  type CreateInstrument,
  type CursorPage,
  type Instrument,
  type InstrumentFacts,
  type InstrumentListQuery,
  type InstrumentMerge,
  type UpdateInstrument,
} from "@iuno/contracts";
import type { CatalogInstrumentRow, InstrumentFactsRecord, InstrumentPosition, InstrumentRepository, InstrumentSort } from "@iuno/db";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { factApplies, findMissingFacts } from "@iuno/domain/instruments";
import { describePriceQuality, staleBefore, type PriceMaxAge } from "@iuno/domain/prices";
import { MONEY_FRACTION_DIGITS, QUANTITY_FRACTION_DIGITS, UNIT_PRICE_FRACTION_DIGITS, wordsOf } from "@iuno/domain/portfolio";

import { decodeCursor, encodeCursor } from "../http/cursor.js";
import { ApiError } from "../http/errors.js";
import { assertIfMatch } from "../http/etag.js";
import type { MutationContext } from "../http/idempotency.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { describeEffect } from "./corporate-actions.js";

const PERCENT_FRACTION_DIGITS = 4;
const FACTS = InstrumentFactSchema.options;
const NOTHING_KNOWN: InstrumentFacts = {
  minimumOrder: null, lotSize: null, fees: null, riskLevel: null, horizonMonthsMinimum: null, liquidity: null,
  category: null, benchmark: null, couponRate: null, couponsPerYear: null, faceValue: null, maturityDate: null, rating: null,
};

const canonical = (value: string, digits: number) => formatDecimal(parseDecimal(value, digits), digits);
const rewrite = (value: string | null, digits: number) => value === null ? null : canonical(value, digits);
const notFound = () => new ApiError(PROBLEM_CODES.resourceNotFound, "Instrumen tidak ditemukan.");
const invalidField = (field: string, message: string) =>
  new ApiError(PROBLEM_CODES.validationError, message, [{ path: ["body", field], code: "custom", message }]);

/** Rows that nobody verified hold placeholders, which must not pass as facts. */
export function factsOf(row: InstrumentFactsRecord): InstrumentFacts {
  if (row.metadataVerifiedOn === null) return NOTHING_KNOWN;
  return {
    minimumOrder: rewrite(row.minimumOrder, MONEY_FRACTION_DIGITS),
    lotSize: rewrite(row.lotSize, QUANTITY_FRACTION_DIGITS),
    fees: FeeScheduleSchema.nullable().catch(null).parse(row.feeSchedule),
    riskLevel: row.riskLevel,
    horizonMonthsMinimum: row.horizonMonthsMinimum,
    liquidity: LiquidityTermsSchema.nullable().catch(null).parse(row.liquidityTerms),
    category: row.category,
    benchmark: row.benchmark,
    couponRate: rewrite(row.couponRate, PERCENT_FRACTION_DIGITS),
    couponsPerYear: row.couponsPerYear,
    faceValue: rewrite(row.faceValue, UNIT_PRICE_FRACTION_DIGITS),
    maturityDate: row.maturityDate,
    rating: row.rating,
  };
}

export function toInstrument(row: CatalogInstrumentRow, maxAge?: PriceMaxAge): Instrument {
  const facts = factsOf(row);
  const assetClass = row.assetClass as AssetClass;
  return {
    id: row.id,
    externalId: row.externalId,
    assetClass,
    symbol: row.symbol,
    name: row.name,
    issuerOrManager: row.issuerOrManager,
    currency: row.currency,
    status: row.status as Instrument["status"],
    ...facts,
    metadata: {
      status: row.metadataStatus as Instrument["metadata"]["status"],
      missing: findMissingFacts(assetClass, facts),
      source: row.metadataSource,
      verifiedOn: row.metadataVerifiedOn,
    },
    price: row.price && {
      unitPrice: canonical(row.price.unitPrice, UNIT_PRICE_FRACTION_DIGITS),
      asOf: row.price.asOf.toISOString(),
      source: row.price.source,
      quality: describePriceQuality({ ...row.price, assetClass }, new Date(), maxAge),
    },
    minimumPurchase: rewrite(row.minimumPurchase, MONEY_FRACTION_DIGITS),
    version: row.version,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toFactsRecord(assetClass: AssetClass, facts: InstrumentFacts, source: { name: string | null; verifiedOn: string | null }): InstrumentFactsRecord {
  const { fees, liquidity, ...rest } = facts;
  return {
    ...rest,
    feeSchedule: fees,
    liquidityTerms: liquidity,
    metadataSource: source.name,
    metadataVerifiedOn: source.verifiedOn,
    metadataStatus: source.verifiedOn === null ? "unverified" : findMissingFacts(assetClass, facts).length === 0 ? "complete" : "partial",
  };
}

/** The given facts, checked against what this asset class can have. */
function readFacts(assetClass: AssetClass, input: Partial<Record<keyof InstrumentFacts, unknown>> & Pick<CreateInstrument, "metadataVerifiedOn">, now: Date) {
  if (input.metadataVerifiedOn !== undefined && input.metadataVerifiedOn > jakartaDateOf(now)) {
    throw invalidField("metadataVerifiedOn", "Tanggal pemeriksaan tidak boleh di masa depan.");
  }
  const given = FACTS.filter((fact) => input[fact] !== undefined);
  const foreign = given.find((fact) => input[fact] !== null && !factApplies(fact, assetClass));
  if (foreign !== undefined) throw invalidField(foreign, "Kupon, pokok, jatuh tempo, dan rating hanya untuk obligasi.");
  return Object.fromEntries(given.map((fact) => [fact, input[fact]])) as Partial<InstrumentFacts>;
}

const cursorOf = (sort: InstrumentSort, { key, name, id }: InstrumentPosition) => encodeCursor([sort, key, name, id]);

/** A cursor only fits the order that it was made for. */
function readCursor(cursor: string, sort: InstrumentSort): InstrumentPosition {
  const [madeFor, key = "", name = "", id = "", ...rest] = decodeCursor(cursor);
  if (rest.length > 0 || madeFor !== sort || !/^\d{1,24}(\.\d{1,20})?$/.test(key) || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) {
    throw new ApiError(PROBLEM_CODES.invalidCursor);
  }
  return { key, name, id };
}

export interface InstrumentOperations {
  list(query: InstrumentListQuery): Promise<CursorPage<Instrument>>;
  get(id: string): Promise<Instrument>;
  create(input: CreateInstrument, context: MutationContext): Promise<Instrument>;
  update(id: string, input: UpdateInstrument, context: MutationContext): Promise<Instrument>;
  merge(id: string, intoId: string, context: MutationContext): Promise<InstrumentMerge>;
}

export class InstrumentService implements InstrumentOperations {
  constructor(
    private readonly catalog: InstrumentRepository,
    private readonly priceMaxAge?: PriceMaxAge,
  ) {}

  async list({ cursor, limit, status, metadata, ...filter }: InstrumentListQuery) {
    const now = new Date();
    const rows = await this.catalog.list({
      ...filter,
      status: status === "all" ? undefined : status,
      metadataStatus: metadata,
      staleBefore: Object.fromEntries(AssetClassSchema.options.map((assetClass) => [assetClass, staleBefore(assetClass, now, this.priceMaxAge)])),
      after: cursor === undefined ? undefined : readCursor(cursor, filter.sort),
      limit: limit + 1,
    });
    const shown = rows.slice(0, limit);
    const last = rows.length > limit ? shown.at(-1) : undefined;
    return {
      items: shown.map((row) => this.describe(row)),
      pageInfo: { nextCursor: last === undefined ? null : cursorOf(filter.sort, last.position), hasNextPage: last !== undefined },
    };
  }

  async get(id: string) {
    return this.describe(await this.find(id));
  }

  async create(input: CreateInstrument, context: MutationContext) {
    const { assetClass, symbol, name, issuerOrManager } = input;
    const facts = { ...NOTHING_KNOWN, ...readFacts(assetClass, input, new Date()) };
    return this.catalog.withCatalogTransaction(context, async (catalog) => {
      const id = await catalog.create({
        externalId: `manual:${wordsOf(symbol ?? name).join("-").slice(0, 80)}:${randomUUID()}`,
        assetClass, symbol, name, issuerOrManager,
        status: "active",
        ...toFactsRecord(assetClass, facts, { name: input.metadataSource ?? null, verifiedOn: input.metadataVerifiedOn ?? null }),
      });
      return this.describe(await this.find(id, catalog));
    });
  }

  async update(id: string, input: UpdateInstrument, context: MutationContext) {
    return this.catalog.withCatalogTransaction(context, async (catalog) => {
      const current = await this.find(id, catalog);
      assertIfMatch(context.ifMatch, current);
      const assetClass = input.assetClass ?? current.assetClass as AssetClass;
      const known = { ...factsOf(current), ...readFacts(assetClass, input, new Date()) };
      // Facts of a bond have no meaning once it turns out to be something else.
      const facts = Object.fromEntries(FACTS.map((fact) => [fact, factApplies(fact, assetClass) ? known[fact] : null])) as InstrumentFacts;
      await catalog.update(current.id, {
        assetClass,
        symbol: input.symbol === undefined ? current.symbol : input.symbol,
        name: input.name ?? current.name,
        issuerOrManager: input.issuerOrManager ?? current.issuerOrManager,
        status: input.status ?? current.status,
        ...toFactsRecord(assetClass, facts, {
          name: input.metadataSource ?? current.metadataSource,
          verifiedOn: input.metadataVerifiedOn ?? current.metadataVerifiedOn,
        }),
      });
      return this.describe(await this.find(current.id, catalog));
    });
  }

  async merge(id: string, intoId: string, context: MutationContext) {
    if (id === intoId) throw invalidField("intoId", "Pilih instrumen lain sebagai tujuan penggabungan.");
    return this.catalog.withCatalogTransaction(context, async (catalog) => {
      const source = await this.find(id, catalog);
      const target = await catalog.get(intoId);
      if (target === undefined || target.id !== intoId) throw invalidField("intoId", "Instrumen tujuan tidak ditemukan atau sudah digabungkan ke instrumen lain.");
      // Merged before: the same request again has nothing left to do.
      if (source.id === target.id) return { instrument: this.describe(target), movedTransactions: 0 };
      if (source.id !== id) throw new ApiError(PROBLEM_CODES.portfolioConflict, `Instrumen ini sudah digabungkan ke ${source.name}.`);
      assertIfMatch(context.ifMatch, source);
      if (source.assetClass !== target.assetClass || source.currency !== target.currency) {
        throw new ApiError(PROBLEM_CODES.portfolioConflict, "Hanya instrumen dengan kelas aset dan mata uang yang sama yang bisa digabungkan. Betulkan dulu datanya.");
      }
      if (await catalog.isUsedByOthers(source.id)) throw new ApiError(PROBLEM_CODES.portfolioConflict, "Instrumen ini juga dipakai akun lain, jadi tidak bisa digabungkan.");
      // Afterwards only the actions of the target count, so they must do the same to the units.
      const actions = await catalog.listCorporateActions([source.id, target.id]);
      const effectsOn = (instrumentId: string) => actions.filter((action) => action.instrumentId === instrumentId).map(describeEffect).sort().join();
      if (effectsOn(source.id) !== effectsOn(target.id)) {
        throw new ApiError(PROBLEM_CODES.portfolioConflict, "Aksi korporasi kedua instrumen ini berbeda. Catat aksi yang sama di keduanya sebelum digabungkan.");
      }
      const movedTransactions = await catalog.merge(source.id, target.id);
      return { instrument: this.describe(await this.find(target.id, catalog)), movedTransactions };
    });
  }

  private describe(row: CatalogInstrumentRow) {
    return toInstrument(row, this.priceMaxAge);
  }

  private async find(id: string, catalog: InstrumentRepository = this.catalog) {
    const row = await catalog.get(id);
    if (row === undefined) throw notFound();
    return row;
  }
}

import { PROBLEM_CODES, type DataHealth, type PriceRefresh } from "@iuno/contracts";
import { DataFetchRepository, findLatestPrices, JobOverviewRepository, PriceRepository, type IunoDatabase } from "@iuno/db";
import { staleBefore, type PriceMaxAge } from "@iuno/domain/prices";

import type { IndicatorOperations } from "../data-sources/indicators.js";
import type { DataSourceOperations } from "../data-sources/service.js";
import { ApiError } from "../http/errors.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { REFRESH_PRICES } from "../jobs/definitions.js";
import type { JobQueue } from "../jobs/jobs.js";

/** Name and plan of a source that is asked automatically. */
export type AskedSource = { name: string; callsPerDay?: number | undefined };

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
/** Prices of delayed sources hardly change faster, and each run costs calls. */
export const REFRESH_EVERY_MS = 15 * 60_000;

export interface DataHealthOperations {
  get(): Promise<DataHealth>;
  refresh(): Promise<PriceRefresh>;
}

type Dependencies = {
  dataSources: DataSourceOperations;
  indicators: Pick<IndicatorOperations, "overview">;
  priceMaxAge: PriceMaxAge;
  priceProviders: readonly AskedSource[];
  jobs: JobQueue | undefined;
};

/** How old and how good the data is, counted per source. */
export class DataHealthService implements DataHealthOperations {
  private readonly fetches: DataFetchRepository;

  constructor(
    private readonly db: IunoDatabase,
    private readonly userId: string,
    private readonly given: Dependencies,
  ) {
    this.fetches = new DataFetchRepository(db);
  }

  async get(): Promise<DataHealth> {
    const now = new Date();
    const { providers, prices } = await this.given.dataSources.overview();
    const outcomes = await this.fetches.countOutcomesSince(new Date(now.getTime() - WEEK_MS));
    const quotas = await this.readQuotas(now);
    const countOf = (name: string, ...wanted: string[]) => outcomes.filter(({ provider, outcome }) => provider === name && wanted.includes(outcome)).reduce((sum, { count }) => sum + count, 0);
    const countWith = (status: "stale" | "missing") => prices.outdated.filter((price) => price.status === status).length;
    return {
      checkedAt: now.toISOString(),
      providers: providers.map((provider) => ({
        ...provider,
        lastWeek: { used: countOf(provider.name, "stored", "unchanged"), held: countOf(provider.name, "held"), failed: countOf(provider.name, "failed") },
        quota: quotas.get(provider.name) ?? null,
      })),
      prices: {
        trackedCount: prices.trackedCount,
        validCount: prices.trackedCount - prices.outdated.length,
        staleCount: countWith("stale"),
        missingCount: countWith("missing"),
        heldCount: prices.held.length,
        sources: await this.listPriceSources(now),
      },
      indicators: (await this.given.indicators.overview()).items.map(({ indicator, status, latest }) => ({ indicator, status, date: latest?.date ?? null, source: latest?.source ?? null })),
      refresh: await this.readRefresh(now, providers, quotas),
    };
  }

  /** Has the sources asked now. The job decides what is still missing. */
  async refresh(): Promise<PriceRefresh> {
    const { jobs } = this.given;
    if (jobs === undefined) throw new ApiError(PROBLEM_CODES.serviceUnavailable);
    const now = new Date();
    const { providers } = await this.given.dataSources.overview();
    const state = await this.readRefresh(now, providers, await this.readQuotas(now));
    if (state.status === "too_soon") {
      const seconds = Math.ceil((Date.parse(state.availableAt!) - now.getTime()) / 1_000);
      throw new ApiError(PROBLEM_CODES.rateLimitExceeded, "Harga baru saja diperbarui. Tunggu sebentar sebelum memintanya lagi.", undefined, { retryAfterSeconds: Math.max(seconds, 1) });
    }
    if (state.status === "no_source") throw new ApiError(PROBLEM_CODES.jobConflict, "Tidak ada sumber yang bisa ditanya otomatis. Harga hanya dicatat manual atau dari CSV.");
    if (state.status === "paused") throw new ApiError(PROBLEM_CODES.jobConflict, "Sumber harganya sedang bermasalah dan diberi jeda.");
    if (state.status === "quota_used_up") throw new ApiError(PROBLEM_CODES.jobConflict, "Kuota sumber harganya sudah habis untuk hari ini.");
    if (state.status === "available") {
      // Two at the same moment become one. The wait is as long as such a period, so the next one is always in another.
      await jobs.enqueue({ type: REFRESH_PRICES, dedupeKey: `by hand ${Math.floor(now.getTime() / REFRESH_EVERY_MS)}` });
    }
    return { ...state, status: "running" };
  }

  private async readRefresh(now: Date, providers: DataSourceProviders, quotas: Quotas): Promise<PriceRefresh> {
    const latest = await new JobOverviewRepository(this.db, this.userId).findLatest(REFRESH_PRICES);
    const lastFinishedAt = latest?.finishedAt?.toISOString() ?? null;
    const answer = (status: PriceRefresh["status"], availableAt: Date | null = null): PriceRefresh => ({ status, availableAt: availableAt?.toISOString() ?? null, lastFinishedAt });
    if (providers.length === 0) return answer("no_source");
    if (latest?.isUnderWay) return answer("running");
    const next = latest && new Date((latest.finishedAt ?? latest.createdAt).getTime() + REFRESH_EVERY_MS);
    if (next !== undefined && next > now) return answer("too_soon", next);
    const pauses = providers.flatMap(({ pausedUntil }) => pausedUntil === null ? [] : [Date.parse(pausedUntil)]);
    if (pauses.length === providers.length) return answer("paused", new Date(Math.min(...pauses)));
    const isUsedUp = (name: string) => { const quota = quotas.get(name); return quota !== undefined && quota.used >= quota.limit; };
    if (providers.every(({ name, pausedUntil }) => pausedUntil !== null || isUsedUp(name))) return answer("quota_used_up", new Date(startOfGmtDay(now).getTime() + DAY_MS));
    return answer("available");
  }

  private async readQuotas(now: Date): Promise<Quotas> {
    const quotas: Quotas = new Map();
    for (const { name, callsPerDay } of this.given.priceProviders) {
      if (callsPerDay !== undefined) quotas.set(name, { limit: callsPerDay, used: await this.fetches.countSince(name, startOfGmtDay(now)) });
    }
    return quotas;
  }

  private async listPriceSources(now: Date): Promise<DataHealth["prices"]["sources"]> {
    const instruments = (await new PriceRepository(this.db, this.userId).listPricedInstruments()).filter(({ assetClass }) => assetClass !== "cash");
    const classOf = new Map(instruments.map(({ id, assetClass }) => [id, assetClass]));
    const sources = new Map<string, DataHealth["prices"]["sources"][number]>();
    for (const { instrumentId, source, asOf } of await findLatestPrices(this.db, [...classOf.keys()])) {
      const date = jakartaDateOf(asOf);
      const known = sources.get(source) ?? { name: source, instrumentCount: 0, staleCount: 0, oldestDate: date, latestDate: date };
      sources.set(source, {
        name: source,
        instrumentCount: known.instrumentCount + 1,
        staleCount: known.staleCount + (asOf < staleBefore(classOf.get(instrumentId)!, now, this.given.priceMaxAge) ? 1 : 0),
        oldestDate: date < known.oldestDate ? date : known.oldestDate,
        latestDate: date > known.latestDate ? date : known.latestDate,
      });
    }
    return [...sources.values()].sort((one, other) => other.instrumentCount - one.instrumentCount || one.name.localeCompare(other.name));
  }
}

type DataSourceProviders = Awaited<ReturnType<DataSourceOperations["overview"]>>["providers"];
type Quotas = Map<string, { limit: number; used: number }>;

/** The day in which providers count calls. */
const startOfGmtDay = (now: Date) => new Date(now.toISOString().slice(0, 10));

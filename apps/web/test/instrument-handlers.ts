import { CreateInstrumentSchema, InstrumentFactSchema, InstrumentListQuerySchema, InstrumentPageSchema, InstrumentSchema, PROBLEM_CODES, UpdateInstrumentSchema, type CreateInstrument, type Instrument, type InstrumentFacts, type UpdateInstrument } from "@iuno/contracts";
import { factApplies, findMissingFacts } from "@iuno/domain/instruments";
import { http, HttpResponse, type HttpHandler } from "msw";
import { catalogInstrument, fixture, moneyMarketFund } from "./fixtures";
import { problem, readMutation } from "./problems";

const FACTS = InstrumentFactSchema.options;

/** As the API answers. What one purchase costs follows from the price there, so a test has to say it. */
export function makeInstrument({ metadata, ...overrides }: Partial<Omit<Instrument, "metadata">> & { metadata?: Pick<Instrument["metadata"], "source" | "verifiedOn"> } = {}): Instrument {
  const instrument = { ...catalogInstrument(moneyMarketFund), ...overrides };
  const missing = findMissingFacts(instrument.assetClass, instrument);
  const verified = metadata?.verifiedOn != null;
  return fixture(InstrumentSchema, {
    ...instrument,
    metadata: { status: !verified ? "unverified" : missing.length === 0 ? "complete" : "partial", missing, source: metadata?.source ?? null, verifiedOn: metadata?.verifiedOn ?? null },
  });
}

const orNull = (facts: Partial<Record<keyof InstrumentFacts, unknown>>) => Object.fromEntries(FACTS.flatMap((fact) => facts[fact] === undefined ? [] : [[fact, facts[fact]]])) as Partial<InstrumentFacts>;

/** The catalog as the API keeps it. */
export function instrumentHandlers(initial: Instrument[] = []) {
  const state = {
    instruments: [...initial],
    /** Every change that was accepted, in order. */
    saved: [] as (CreateInstrument | UpdateInstrument)[],
  };
  const handlers: HttpHandler[] = [
    http.get("*/v1/instruments", ({ request }) => {
      const query = InstrumentListQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
      const within = (limit: number | string | undefined, value: number | string | null) => limit === undefined || (value !== null && Number(value) <= Number(limit));
      const words = (query.search ?? "").toLowerCase();
      const found = state.instruments.filter((item) =>
        [item.name, item.symbol ?? "", item.issuerOrManager].some((text) => text.toLowerCase().includes(words))
        && (query.assetClass === undefined || item.assetClass === query.assetClass)
        && (query.status === "all" || item.status === query.status)
        && (query.metadata === undefined || item.metadata.status === query.metadata)
        && (query.priceQuality === undefined || (item.price?.quality ?? "unavailable") === query.priceQuality)
        && within(query.maxMinimumPurchase, item.minimumPurchase)
        && within(query.maxRiskLevel, item.riskLevel)
        && within(query.horizonMonths, item.horizonMonthsMinimum));
      const rank = (item: Instrument) => query.sort === "name" ? 0 : Number(item[query.sort] ?? Infinity);
      found.sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)) || a.name.localeCompare(b.name));
      const start = Number(query.cursor ?? 0);
      const hasNextPage = start + query.limit < found.length;
      return HttpResponse.json(fixture(InstrumentPageSchema, { items: found.slice(start, start + query.limit), pageInfo: { hasNextPage, nextCursor: hasNextPage ? String(start + query.limit) : null } }));
    }),
    http.get("*/v1/instruments/:id", ({ request, params }) => {
      const found = state.instruments.find(({ id }) => id === params.id);
      return found ? HttpResponse.json(found) : problem(request, 404, PROBLEM_CODES.resourceNotFound, "Instrumen tidak ditemukan.");
    }),
    http.post("*/v1/instruments", async ({ request }) => {
      const input = await readMutation(request, CreateInstrumentSchema);
      if (input instanceof Response) return input;
      const { metadataSource, metadataVerifiedOn, assetClass, symbol, name, issuerOrManager, ...facts } = input;
      const created = makeInstrument({ id: crypto.randomUUID(), externalId: `manual:${name}`, assetClass, symbol, name, issuerOrManager, ...orNull(facts), minimumPurchase: facts.minimumOrder ?? null, metadata: { source: metadataSource ?? null, verifiedOn: metadataVerifiedOn ?? null } });
      state.saved.push(input);
      state.instruments.push(created);
      return HttpResponse.json(created, { status: 201 });
    }),
    http.patch("*/v1/instruments/:id", async ({ request, params }) => {
      const input = await readMutation(request, UpdateInstrumentSchema);
      if (input instanceof Response) return input;
      const current = state.instruments.find(({ id }) => id === params.id);
      if (!current) return problem(request, 404, PROBLEM_CODES.resourceNotFound, "Instrumen tidak ditemukan.");
      if (request.headers.get("If-Match") !== `"${current.version}"`) return problem(request, 412, PROBLEM_CODES.preconditionFailed, "Data ini sudah diubah dari tempat lain.");
      const { metadataSource, metadataVerifiedOn, assetClass = current.assetClass, symbol = current.symbol, name = current.name, issuerOrManager = current.issuerOrManager, status = current.status, ...facts } = input;
      const known = { ...current, ...orNull(facts) };
      const changed = makeInstrument({
        ...known,
        ...Object.fromEntries(FACTS.filter((fact) => !factApplies(fact, assetClass)).map((fact) => [fact, null])),
        assetClass, symbol, name, issuerOrManager, status,
        version: current.version + 1,
        minimumPurchase: known.minimumOrder ?? current.minimumPurchase,
        metadata: { source: metadataSource ?? current.metadata.source, verifiedOn: metadataVerifiedOn ?? current.metadata.verifiedOn },
      });
      state.saved.push(input);
      state.instruments = state.instruments.map((item) => item.id === changed.id ? changed : item);
      return HttpResponse.json(changed);
    }),
  ];
  return { state, handlers };
}

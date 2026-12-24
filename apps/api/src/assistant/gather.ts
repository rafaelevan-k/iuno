import { findScenario, findTerms, MAX_FACTS, MAX_JOURNAL_ENTRIES, type AssistantFactInput, type AssistantInput, type AssistantJournalInput } from "@iuno/ai";
import {
  MAXIMUM_COMPARED, PROBLEM_CODES, ScenarioParametersSchema,
  type AssistantDataKind, type AssistantGap, type AssistantTopic, type Goal, type Instrument, type InstrumentMetric, type PortfolioHolding, type PortfolioSummary, type ScenarioParameters, type ScenarioResult, type Settings,
} from "@iuno/contracts";
import { addMonths } from "@iuno/domain/goals";
import { assessComparison } from "@iuno/domain/instruments";

import { ApiError } from "../http/errors.js";
import { jakartaDateOf, startOfJakartaDate } from "../jakarta-time.js";
import { ASSET_CLASS_NAMES } from "../recommendations/labels.js";
import { SCENARIO_OPTIONS } from "../scenarios/options.js";
import { describeDay, listInWords } from "../wording.js";
import { isChangeMetric, METRIC_NAMES, NOT_SHARED_TEXTS, NOTHING_RECORDED_TEXTS, RISK_SCORE_NAMES } from "./labels.js";
import type { AssistantSources, ReadableEntry } from "./sources.js";

/** How many goals are read. There are rarely more than a handful. */
const MAX_GOALS = 10;
const MAX_COMPARABLES = 2;
const MAX_TERMS = 5;
/** A holding is worth another look after this, also when nothing happens. */
const REVIEW_AFTER_MONTHS = 3;
/** What stands in for a scenario that the question does not describe. */
const USUAL_SCENARIOS = ["market_correction", "rate_up", "income_loss"] as const;

export type AssistantQuestion = Readonly<{
  topic: Exclude<AssistantTopic, "recommendation">;
  text: string;
  dataKinds: readonly AssistantDataKind[];
  /** What it names, or was asked about. At most as many as can be compared. */
  instruments: readonly Instrument[];
  /** Who gets the data. */
  provider: string;
}>;

/** What is known for a question, and what is not. */
export type Gathered = Omit<AssistantInput, "question" | "today" | "earlier" | "gaps"> & Readonly<{
  gaps: readonly AssistantGap[];
  /** Choices of Iuno that the answer rests on. */
  assumptions: readonly string[];
  /** The kinds that something was found of. */
  dataKinds: readonly AssistantDataKind[];
  reviewOn: string | null;
}>;

type Value = Pick<AssistantFactInput, "label" | "value" | "unit"> & Partial<Pick<AssistantFactInput, "isChange" | "source">>;
type AvailableMetric = Extract<InstrumentMetric, { status: "available" }>;

/** Whatever was not filled in yet counts as not there. */
async function orNull<Result>(read: Promise<Result>): Promise<Result | null> {
  try {
    return await read;
  } catch (error) {
    if (error instanceof ApiError && error.code === PROBLEM_CODES.resourceNotFound) return null;
    throw error;
  }
}

const nameInShort = ({ name, symbol }: Pick<Instrument, "name" | "symbol">) => symbol ?? name;
/** The first few by name, so that a long list stays readable. */
const listSome = (names: readonly string[], most = 5) => listInWords(names.length > most ? [...names.slice(0, most), `${names.length - most} lainnya`] : names);
const isZero = (value: string) => !/[1-9]/.test(value);

/** Collects everything that a question needs and the user allows for it. It only reads. */
export async function gatherData(question: AssistantQuestion, sources: AssistantSources, now = new Date()): Promise<Gathered> {
  const today = jakartaDateOf(now);
  const { topic } = question;
  const facts: AssistantFactInput[] = [];
  const journal: AssistantJournalInput[] = [];
  const gaps: AssistantGap[] = [];
  const assumptions: string[] = [];
  const kinds = new Set<AssistantDataKind>();
  const instruments = new Map<string, AssistantInput["instruments"][number]>();
  const goals = new Map<string, AssistantInput["goals"][number]>();
  let reviewOn = topic === "holding" ? addMonths(today, REVIEW_AFTER_MONTHS) : null;

  const allows = (kind: AssistantDataKind) => question.dataKinds.includes(kind);
  const addGap = (code: AssistantGap["code"], text: string, dataKind: AssistantDataKind | null = null) => { gaps.push({ code, dataKind, text }); };
  const add = (about: AssistantFactInput["about"], asOf: Date, values: readonly Value[]) => {
    facts.push(...values.map((value) => ({ about, asOf, source: null, isChange: false, ...value })));
  };
  /** Runs `read` for a kind that the user allows; else, or when there is nothing, says so. */
  const use = async (kind: AssistantDataKind, read: () => Promise<boolean>) => {
    if (!allows(kind)) return addGap("not_shared", NOT_SHARED_TEXTS[kind], kind);
    if (await read()) kinds.add(kind);
    else addGap("nothing_recorded", NOTHING_RECORDED_TEXTS[kind], kind);
  };
  const addInstrument = ({ id, name, symbol, assetClass }: Pick<Instrument, "id" | "name" | "symbol" | "assetClass">, role: AssistantInput["instruments"][number]["role"]) => {
    if (!instruments.has(id)) instruments.set(id, { id, name, symbol, assetClass, role });
    return { type: "instrument", id } as const;
  };

  const terms = findTerms(question.text).slice(0, MAX_TERMS);
  const done = (): Gathered => {
    if (facts.length > MAX_FACTS) {
      facts.length = MAX_FACTS;
      addGap("shortened", "Datamu terlalu banyak untuk satu pertanyaan, jadi sebagian tidak ikut dipakai. Tanyakan satu instrumen atau tujuan supaya lebih lengkap.");
    }
    const used = new Set([...facts.flatMap(({ about }) => about?.id ?? []), ...journal.flatMap(({ instrumentId }) => instrumentId ?? []), ...question.instruments.map(({ id }) => id)]);
    return {
      topic, terms, facts, journal, gaps, assumptions, reviewOn, dataKinds: [...kinds],
      instruments: [...instruments.values()].filter(({ id }) => used.has(id)),
      goals: [...goals.values()].filter(({ id }) => used.has(id)),
    };
  };

  if (topic === "term") {
    // Nothing about the user is needed to explain a word.
    if (terms.length === 0) addGap("unknown_term", "Istilah ini belum ada di daftar istilah Iuno.");
    return done();
  }

  for (const instrument of question.instruments) addInstrument(instrument, "asked");
  const settings = await sources.settings.get();

  function addTotals(summary: PortfolioSummary) {
    const { incomeAndCosts: { dividends, coupons, fees, taxes } } = summary;
    add(null, new Date(summary.asOf), [
      { label: "Nilai seluruh portofolio", value: summary.totalValue, unit: "idr" },
      { label: "Kas di portofolio", value: summary.cashBalance, unit: "idr" },
      { label: "Modal dari semua yang masih dimiliki", value: summary.investedAmount, unit: "idr" },
      { label: "Laba atau rugi yang belum direalisasi", value: summary.unrealizedPnl, unit: "idr", isChange: true },
      { label: "Laba atau rugi yang sudah direalisasi", value: summary.realizedPnl, unit: "idr", isChange: true },
      ...([["Dividen yang diterima", dividends], ["Kupon yang diterima", coupons], ["Biaya yang dibayar", fees], ["Pajak yang dibayar", taxes]] as const)
        .flatMap(([label, value]): Value[] => isZero(value) ? [] : [{ label, value, unit: "idr" }]),
    ]);
    if (summary.cashIncomplete !== null) {
      addGap("cash_incomplete", `Catatan setoranmu belum lengkap sejak ${describeDay(summary.cashIncomplete.since)}, jadi kas dan porsi portofoliomu bisa meleset.`, "portfolio");
    }
  }

  function addShares(summary: PortfolioSummary, limits: Pick<Settings, "maxAssetClassExposure">) {
    const targets = new Map(summary.allocationDrift?.items.map(({ assetClass, targetPercent }) => [assetClass, targetPercent]));
    add(null, new Date(summary.asOf), summary.allocation.flatMap(({ assetClass, percent }): Value[] => {
      const name = ASSET_CLASS_NAMES[assetClass];
      const [limit, target] = [assetClass === "cash" ? undefined : limits.maxAssetClassExposure[assetClass], targets.get(assetClass)];
      return [
        { label: `Porsi ${name}`, value: percent, unit: "percent" },
        ...(limit === undefined ? [] : [{ label: `Batas porsi ${name}`, value: limit, unit: "percent" } as const]),
        ...(target === undefined ? [] : [{ label: `Target porsi ${name}`, value: target, unit: "percent" } as const]),
      ];
    }));
  }

  function addHolding(holding: PortfolioHolding, summary: PortfolioSummary, isInDetail: boolean) {
    const about = addInstrument(holding.instrument, "owned");
    const priced = new Date(holding.priceAsOf ?? summary.asOf);
    const source = holding.priceSource;
    add(about, priced, [
      { label: "Nilai yang dimiliki", value: holding.currentValue, unit: "idr", source },
      { label: "Porsi dari portofolio", value: holding.allocationPercent, unit: "percent", source },
      { label: "Laba atau rugi yang belum direalisasi", value: holding.unrealizedPnl, unit: "idr", source, isChange: true },
      ...(isInDetail ? [
        { label: "Jumlah yang dimiliki", value: holding.quantity, unit: "units" },
        { label: "Modal", value: holding.costBasis, unit: "idr" },
        { label: "Harga terakhir per unit", value: holding.latestUnitPrice, unit: "idr", source },
      ] as const : []),
      ...(holding.maturedOn === null ? [] : [{ label: "Tanggal pokoknya dibayar kembali", value: holding.maturedOn, unit: "date" } as const]),
    ]);
  }

  function addPriceGap(holdings: readonly PortfolioHolding[]) {
    const old = holdings.filter(({ priceQuality, maturedOn }) => maturedOn === null && (priceQuality === "stale" || priceQuality === "unavailable"));
    if (old.length > 0) addGap("price", `Harga ${listSome(old.map(({ instrument }) => nameInShort(instrument)))} belum diperbarui, jadi nilainya perkiraan.`, "portfolio");
  }

  /** What can be measured without knowing who owns it. */
  async function addInstrumentFacts(shown: readonly Instrument[]) {
    const compared = shown.length > 1 ? await sources.comparison.compare(shown.map(({ id }) => id)) : null;
    if (compared !== null && !compared.comparable) {
      addGap("nothing_to_compare", `${listInWords(shown.map(nameInShort))} berbeda jenis, jadi ukurannya tidak bisa dibandingkan langsung.`);
    }
    for (const instrument of shown) {
      const about = { type: "instrument", id: instrument.id } as const;
      const metrics = compared?.comparable === true
        ? compared.instruments.find(({ instrument: { id } }) => id === instrument.id)?.metrics ?? []
        : (await sources.metrics.get(instrument.id)).metrics;
      const available = metrics.filter((metric): metric is AvailableMetric => metric.status === "available");
      for (const { type, value, unit, asOf } of available) {
        add(about, startOfJakartaDate(asOf), [{ label: METRIC_NAMES[type], value, unit, isChange: isChangeMetric(type) }]);
      }
      if (available.length === 0) addGap("price", `Ukuran kinerja dan biaya ${nameInShort(instrument)} belum bisa dihitung, karena riwayat harga atau data produknya belum cukup.`);
      const { riskLevel, horizonMonthsMinimum, maturityDate, metadata } = instrument;
      add(about, metadata.verifiedOn === null ? now : startOfJakartaDate(metadata.verifiedOn), [
        ...(riskLevel === null ? [] : [{ label: "Tingkat risiko", value: String(riskLevel), unit: "level" } as const]),
        ...(horizonMonthsMinimum === null ? [] : [{ label: "Jangka waktu paling sedikit", value: String(horizonMonthsMinimum), unit: "months" } as const]),
        ...(maturityDate === null ? [] : [{ label: "Tanggal jatuh tempo", value: maturityDate, unit: "date" } as const]),
      ]);
    }
  }

  async function findComparable(asked: Instrument): Promise<Instrument[]> {
    const describe = (instrument: Instrument) => ({ ...instrument, latestPriceOn: instrument.price && jakartaDateOf(new Date(instrument.price.asOf)) });
    return (await sources.catalog.list())
      .filter((other) => other.id !== asked.id && other.status === "active" && other.price !== null && !settings.excludedInstrumentIds.includes(other.id))
      .filter((other) => {
        const { comparable, issues } = assessComparison([describe(asked), describe(other)], today);
        // Another class is never comparable, and whatever cannot be checked is not called similar either.
        return comparable && issues.every(({ code }) => code === "price_dates");
      })
      .sort((left, right) => left.name.localeCompare(right.name, "id"))
      .slice(0, MAX_COMPARABLES);
  }

  function addGoal(goal: Goal) {
    goals.set(goal.id, { id: goal.id, name: goal.name });
    add({ type: "goal", id: goal.id }, now, [
      { label: "Target dana", value: goal.targetAmount, unit: "idr" },
      { label: "Tanggal target", value: goal.targetDate, unit: "date" },
      { label: "Dana terkumpul", value: goal.progress.fundedAmount, unit: "idr" },
      { label: "Bagian target yang sudah terkumpul", value: goal.progress.percent, unit: "percent" },
      { label: "Sisa waktu", value: String(goal.plan.monthsRemaining), unit: "months" },
      ...(goal.plan.requiredMonthlyContribution === null ? [] : [{ label: "Kontribusi yang dibutuhkan per bulan", value: goal.plan.requiredMonthlyContribution, unit: "idr" } as const]),
    ]);
  }

  const useGoals = () => use("goals", async () => {
    const { items, pageInfo } = await sources.goals.list({ status: "active", limit: MAX_GOALS });
    items.forEach(addGoal);
    if (pageInfo.hasNextPage) addGap("shortened", `Hanya ${MAX_GOALS} tujuan yang ikut dipakai.`, "goals");
    return items.length > 0;
  });

  const useFinances = () => use("finances", async () => {
    const baseline = await orNull(sources.finances.getCurrent());
    if (baseline === null) return false;
    add(null, new Date(baseline.effectiveFrom), [
      { label: "Pemasukan per bulan", value: baseline.monthlyIncome, unit: "idr" },
      { label: "Pengeluaran per bulan", value: baseline.monthlyExpenses, unit: "idr" },
      { label: "Total utang", value: baseline.totalDebt, unit: "idr" },
      { label: "Dana darurat sekarang", value: baseline.emergencyFundCurrent, unit: "idr" },
      { label: "Target dana darurat", value: baseline.emergencyFundTarget, unit: "idr" },
      { label: "Budget investasi per bulan", value: baseline.investableBudget, unit: "idr" },
      ...(isZero(baseline.liquidityNeed) ? [] : [{ label: "Dana untuk kebutuhan dekat", value: baseline.liquidityNeed, unit: "idr" } as const]),
    ]);
    return true;
  });

  const useRisk = (withScores: boolean) => use("risk_profile", async () => {
    const assessment = await orNull(sources.risk.getCurrent());
    if (assessment === null) return false;
    add(null, new Date(assessment.effectiveFrom), [
      { label: "Batas tingkat risiko instrumen", value: String(assessment.maxInstrumentRiskLevel), unit: "level" },
      ...(withScores ? Object.entries(assessment.scores).map(([score, value]) => ({ label: RISK_SCORE_NAMES[score as keyof typeof RISK_SCORE_NAMES], value: String(value), unit: null })) : []),
    ]);
    return true;
  });

  async function useJournal(instrumentIds: readonly (string | undefined)[]) {
    if (!allows("journal")) {
      if (/\b(?:jurnal|catatan)/i.test(question.text)) addGap("not_shared", NOT_SHARED_TEXTS.journal, "journal");
      return;
    }
    const isAny = (await Promise.all(instrumentIds.map((id) => sources.journal.hasEntries(id)))).includes(true);
    if (!isAny) return addGap("nothing_recorded", NOTHING_RECORDED_TEXTS.journal, "journal");
    if (!await sources.journal.mayBeSentTo(question.provider)) {
      return addGap("journal_not_allowed", "Jurnalmu tidak ikut dipakai, karena kamu belum mengizinkan penyedia AI ini membacanya.", "journal");
    }
    const entries: ReadableEntry[] = (await Promise.all(instrumentIds.map((instrumentId) => sources.journal.listAllowed({ instrumentId, limit: MAX_JOURNAL_ENTRIES })))).flat()
      .sort((left, right) => right.writtenAt.getTime() - left.writtenAt.getTime())
      .slice(0, MAX_JOURNAL_ENTRIES);
    if (entries.length === 0) return addGap("journal_not_allowed", "Tidak ada catatan jurnal tentang ini yang kamu izinkan dibaca AI.", "journal");
    kinds.add("journal");
    journal.push(...entries);
    for (const { reviewAt } of entries) {
      const planned = reviewAt === null ? null : jakartaDateOf(reviewAt);
      if (reviewOn !== null && planned !== null && planned >= today && planned < reviewOn) reviewOn = planned;
    }
  }

  function addScenario(result: ScenarioResult, after: string, isOnlyOne: boolean) {
    const at = new Date(result.calculatedAt);
    const { portfolio, cashFlow } = result;
    if (allows("portfolio") && portfolio.holdings.length > 0) {
      kinds.add("portfolio");
      add(null, at, [
        { label: `Nilai portofolio ${after}`, value: portfolio.after, unit: "idr" },
        { label: `Perubahan nilai portofolio ${after}`, value: portfolio.change, unit: "idr", isChange: true },
        ...(portfolio.changePercent === null ? [] : [{ label: `Perubahan nilai portofolio dalam persen ${after}`, value: portfolio.changePercent, unit: "percent", isChange: true } as const]),
      ]);
      for (const holding of portfolio.holdings.filter(({ instrumentId }) => question.instruments.some(({ id }) => id === instrumentId))) {
        add({ type: "instrument", id: holding.instrumentId }, at, [
          { label: `Nilai ${after}`, value: holding.after, unit: "idr" },
          { label: `Perubahan nilai ${after}`, value: holding.change, unit: "idr", isChange: true },
        ]);
      }
      if (isOnlyOne && !isZero(portfolio.uncertainValue)) addGap("price", "Dampak suku bunga ke sebagian kepemilikanmu belum bisa dihitung, karena durasinya tidak diketahui.", "portfolio");
    }
    if (allows("goals")) {
      for (const goal of result.goals.slice(0, MAX_GOALS)) {
        kinds.add("goals");
        goals.set(goal.id, { id: goal.id, name: goal.name });
        add({ type: "goal", id: goal.id }, at, [
          { label: `Bagian target yang terkumpul ${after}`, value: goal.after.fundedPercent, unit: "percent" },
          ...(goal.after.requiredMonthlyContribution === null ? [] : [{ label: `Kontribusi yang dibutuhkan per bulan ${after}`, value: goal.after.requiredMonthlyContribution, unit: "idr" } as const]),
          // The projection rests on the budget, which belongs to the finances.
          ...(goal.after.shortfallAmount === null || !allows("finances") ? [] : [{ label: `Kekurangan pada tanggal target ${after}`, value: goal.after.shortfallAmount, unit: "idr" } as const]),
        ]);
      }
    }
    if (allows("finances") && cashFlow !== null) {
      kinds.add("finances");
      add(null, at, [
        { label: `Investasi per bulan ${after}`, value: cashFlow.after.monthlyContribution, unit: "idr" },
        { label: `Yang diambil dari dana darurat per bulan ${after}`, value: cashFlow.after.monthlyShortage, unit: "idr" },
        { label: `Sisa dana darurat ${after}`, value: cashFlow.after.emergencyFund, unit: "idr" },
        ...(cashFlow.after.emptyAfterMonths === null ? [] : [{ label: `Dana darurat habis dalam ${after}`, value: String(cashFlow.after.emptyAfterMonths), unit: "months" } as const]),
      ]);
    }
  }

  async function useScenario() {
    const asked = findScenario(question.text);
    const parsed = asked?.parameters == null ? null : ScenarioParametersSchema.safeParse(asked.parameters);
    if (asked?.isNotCovered === true || parsed?.success === false) {
      addGap("scenario_not_covered", "Sebagian perubahan yang kamu tanyakan di luar yang bisa dihitung simulasi Iuno.");
    }
    if (parsed?.success === true) {
      const result = await sources.scenarios.run(parsed.data);
      const { rateChange, marketDropPercent, incomeDropPercent, incomeDropMonths, contributionChangePercent } = result.parameters;
      add(null, new Date(result.calculatedAt), [
        ...(isZero(marketDropPercent) ? [] : [{ label: "Penurunan harga saham di skenario ini", value: marketDropPercent, unit: "percent" } as const]),
        ...(isZero(rateChange) ? [] : [{ label: "Perubahan suku bunga di skenario ini", value: rateChange, unit: "percentage_points", isChange: true } as const]),
        ...(isZero(incomeDropPercent) ? [] : [
          { label: "Pemasukan yang hilang di skenario ini", value: incomeDropPercent, unit: "percent" } as const,
          { label: "Lama pemasukan hilang di skenario ini", value: String(incomeDropMonths), unit: "months" } as const,
        ]),
        ...(isZero(contributionChangePercent) ? [] : [{ label: "Perubahan investasi per bulan di skenario ini", value: contributionChangePercent, unit: "percent", isChange: true } as const]),
      ]);
      addScenario(result, "di skenario ini", true);
      if (asked!.isSizeAssumed) assumptions.push("Pertanyaanmu tidak menyebut besar perubahannya, jadi Iuno memakai ukuran yang umum.");
    } else {
      const presets = SCENARIO_OPTIONS.presets.filter(({ id }) => (USUAL_SCENARIOS as readonly string[]).includes(id));
      for (const { name, parameters } of presets) addScenario(await sources.scenarios.run(parameters as ScenarioParameters), `di skenario ${name}`, false);
      assumptions.push(...presets.map(({ name, description }) => `${name}: ${description}`));
    }
    assumptions.push("Simulasi memakai kepekaan tiap kelas aset menurut asumsi Iuno, dan hasil investasi 0% per tahun untuk tujuan.");
  }

  if (topic === "scenario") {
    await use("portfolio", async () => {
      const summary = await sources.portfolio.getSummary();
      if (summary.transactionCount === 0) return false;
      addTotals(summary);
      addPriceGap(summary.holdings);
      for (const holding of summary.holdings.filter(({ instrument }) => question.instruments.some(({ id }) => id === instrument.id))) addHolding(holding, summary, false);
      return true;
    });
    await useGoals();
    await useFinances();
    await useScenario();
    return done();
  }

  const askedIds = new Set(question.instruments.map(({ id }) => id));
  // There can be many of these, so they come last: whatever is too much is left out at the end.
  let addOtherHoldings = () => {};
  await use("portfolio", async () => {
    const summary = await sources.portfolio.getSummary();
    if (summary.transactionCount === 0) return false;
    addTotals(summary);
    addShares(summary, settings);
    const largestFirst = [...summary.holdings].sort((left, right) => Number(right.currentValue) - Number(left.currentValue));
    const shown = askedIds.size === 0 ? largestFirst : largestFirst.filter(({ instrument }) => askedIds.has(instrument.id));
    if (askedIds.size > 0) for (const holding of shown) addHolding(holding, summary, true);
    else addOtherHoldings = () => { for (const holding of shown) addHolding(holding, summary, false); };
    addPriceGap(shown);
    if (topic === "holding" && askedIds.size === 0 && summary.holdings.length > 1) {
      addGap("which_instrument", "Pertanyaanmu tidak menyebut instrumennya, jadi semua kepemilikanmu ikut dilihat secara garis besar. Sebutkan namanya supaya jawabannya lebih rinci.");
    }
    return true;
  });
  await useRisk(topic === "portfolio");
  await useGoals();
  await useFinances();
  if (question.instruments.length > 0) {
    const [asked] = question.instruments;
    const comparable = question.instruments.length === 1 ? await findComparable(asked!) : [];
    if (question.instruments.length === 1 && comparable.length === 0) {
      addGap("nothing_to_compare", `Belum ada instrumen lain di katalog yang sebanding dengan ${nameInShort(asked!)}.`);
    }
    for (const instrument of comparable) addInstrument(instrument, "comparable");
    await addInstrumentFacts([...question.instruments, ...comparable].slice(0, MAXIMUM_COMPARED));
  }
  addOtherHoldings();
  await useJournal(askedIds.size === 0 ? [undefined] : [...askedIds]);
  return done();
}

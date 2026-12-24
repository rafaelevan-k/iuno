import type { AssetClass, Recommendation, RecommendationFact, RecommendationFactType } from "@iuno/contracts";
import { ALLOCATION_FORMULA_VERSION, PRICE_BUFFER_PERCENT } from "@iuno/domain/allocation";
import { candidateKindOf, type CandidateKind } from "@iuno/domain/eligibility";
import { SNAPSHOT_VERSION, type Decision, type DecisionSnapshot, type HoldingReview, type SnapshotCandidate } from "@iuno/domain/recommendation";
import { SCORE_COMPONENTS, SCORE_FORMULA_VERSION, type CandidateScore } from "@iuno/domain/scoring";

import { jakartaDateOf } from "../jakarta-time.js";
import { SIGNAL_TEXTS } from "../behavior/texts.js";
import { formatShare, moneyFromMinor, moneyToMinor } from "../portfolio/amounts.js";
import { describeDay, describeNumber, describePrice, listInWords } from "../wording.js";
import { ASSET_CLASS_NAMES, COMPONENT_NAMES, CONFIDENCE_TEXTS, CONSTRAINT_REASONS, describePercent, KIND_NAMES, KIND_RISKS } from "./labels.js";

/** Something that was worked out for this user. Claims refer to it by its key. */
export type ExplainedFact = Readonly<{
  key: string;
  type: RecommendationFactType;
  value: string;
  unit: RecommendationFact["unit"];
  instrumentId: string | null;
  /** The asset class or the issuer that it is about. */
  subject: string | null;
  marketSnapshotId: string | null;
  asOf: string;
  receivedAt: string;
  formulaVersion: string;
}>;

/** `facts` holds keys of `ExplainedFact`s and IDs of facts about instruments, which exist already. */
export type Claim = Readonly<{
  code: string;
  text: string;
  /** The candidate or the holding that it is about. */
  instrumentId: string | null;
  facts: readonly string[];
}>;

export type Explanation = Readonly<{
  summary: string;
  facts: readonly ExplainedFact[];
  reasons: readonly Claim[];
  risks: readonly Claim[];
  assumptions: readonly Claim[];
  alternatives: readonly Readonly<{ instrumentId: string; text: string; facts: readonly string[] }>[];
  invalidationTriggers: readonly Claim[];
  confidence: readonly Claim[];
  /** What patterns in the decisions of the user changed here, or ask for. Not for AI. */
  behavior: Readonly<Recommendation["behavior"]>;
}>;

const PERCENT_FRACTION_DIGITS = 2;
/** More names than this are only counted. */
const MAX_NAMES = 3;
const DRAWDOWNS = ["max_drawdown_3y", "max_drawdown_1y"] as const;

const isPositive = (amount: string) => /[1-9]/.test(amount) && !amount.startsWith("-");
const nameOf = ({ name, symbol }: Pick<SnapshotCandidate, "name" | "symbol">) => symbol === null || symbol === name ? name : `${name} (${symbol})`;
/** For values that were worked out with more digits than anybody needs to read; the fact keeps them all. */
const describeRounded = (value: string, digits: number) => describeNumber(Number(value).toFixed(digits));
const describeMonths = (months: number) => months > 0 && months % 12 === 0 ? `${months / 12} tahun` : `${months} bulan`;
const listNames = (names: readonly string[]) => names.length <= MAX_NAMES ? listInWords(names) : listInWords([...names.slice(0, MAX_NAMES), `${names.length - MAX_NAMES} lainnya`]);

/** What speaks for a candidate most. */
export const strongestComponents = ({ components }: CandidateScore) =>
  SCORE_COMPONENTS.map((component) => ({ component, points: Number(components[component].score ?? 0) * components[component].weight }))
    .filter(({ points }) => points > 0)
    .sort((left, right) => right.points - left.points)
    .slice(0, 2).map(({ component }) => component);

/**
 * Puts a decision into words with fixed sentences. It adds nothing of its own:
 * every number comes from the snapshot or the decision and gets a fact.
 */
export function explain(snapshot: DecisionSnapshot, decision: Decision): Explanation {
  const { request, finances, limits, risk, goal } = snapshot;
  const { action, plan, screening, scores } = decision;
  const { cash, portfolioValueMinor } = screening;
  const candidates = new Map(snapshot.candidates.map((candidate) => [candidate.id, candidate]));
  const scoreOf = new Map(scores.map((score) => [score.id, score]));
  const holdingNames = new Map(snapshot.portfolio.holdings.map(({ instrumentId, name }) => [instrumentId, name]));
  const find = (id: string) => candidates.get(id)!;
  const kindOf = (id: string) => candidateKindOf(find(id));

  const facts = new Map<string, ExplainedFact>();
  /** Remembers the value behind a claim, once, and gives the key that refers to it. */
  function fact(type: RecommendationFactType, value: string, unit: ExplainedFact["unit"], formulaVersion: string, about: Partial<Pick<ExplainedFact, "instrumentId" | "subject" | "marketSnapshotId" | "asOf" | "receivedAt">> & { key?: string } = {}): string {
    const { key = type, instrumentId = null, subject = null, marketSnapshotId = null, asOf = snapshot.evaluatedAt, receivedAt = snapshot.evaluatedAt } = about;
    facts.set(key, { key, type, value, unit, instrumentId, subject, marketSnapshotId, asOf, receivedAt, formulaVersion });
    return key;
  }
  const given = (type: RecommendationFactType, amount: string) => fact(type, amount, "idr", SNAPSHOT_VERSION);
  const decided = (type: RecommendationFactType, minor: bigint) => fact(type, moneyFromMinor(minor), "idr", decision.formulaVersion);
  const planned = (type: RecommendationFactType, minor: bigint, instrumentId: string | null = null) =>
    fact(type, moneyFromMinor(minor), "idr", ALLOCATION_FORMULA_VERSION, { instrumentId, ...(instrumentId === null ? {} : { key: `${type}:${instrumentId}` }) });
  function priceFact(id: string): string[] {
    const { price } = find(id);
    return price === null ? [] : [fact("unit_price", price.unitPrice, "idr", SNAPSHOT_VERSION, { key: `unit_price:${id}`, instrumentId: id, marketSnapshotId: price.marketSnapshotId, asOf: price.asOf, receivedAt: price.receivedAt })];
  }
  const claimAbout = (instrumentId: string | null, code: string, text: string, ...keys: readonly string[]): Claim => ({ code, text, instrumentId, facts: [...new Set(keys)] });
  const claim = (code: string, text: string, ...keys: readonly string[]) => claimAbout(null, code, text, ...keys);

  function explainCash(): Claim {
    const setApart = ([
      ["kebutuhan dalam waktu dekat", "liquidity_need", finances.liquidityNeed],
      ["pembelian lain yang sudah direncanakan", "committed_purchases", request.committedPurchases],
      ["cadangan kas", "cash_buffer", limits.cashBuffer],
    ] as const).filter(([, , amount]) => isPositive(amount));
    const available = moneyFromMinor(cash.availableCashMinor);
    const keys = [given("requested_amount", request.amount), given("confirmed_free_cash", request.confirmedFreeCash), decided("available_cash", cash.availableCashMinor), ...setApart.map(([, type, amount]) => given(type, amount))];
    const counted = [`kas bebasmu ${describePrice(request.confirmedFreeCash)}`, ...setApart.map(([name, , amount]) => `${name} ${describePrice(amount)}`)];
    const asked = `Dari ${describePrice(request.amount)} yang kamu ajukan,`;
    const text = available === moneyFromMinor(0n) ? `${asked} tidak ada yang bisa diinvestasikan sekarang.`
      : cash.investableCashMinor === 0n ? `${asked} ${describePrice(available)} memang bebas dipakai, tetapi belum untuk investasi.`
        : `${asked} ${describePrice(available)} bisa diinvestasikan.`;
    return claim("available_cash", available === request.amount ? text : `${text} Yang diperhitungkan: ${listInWords(counted)}.`, ...keys);
  }

  function explainEmergencyFund(): Claim {
    const current = given("emergency_fund_current", finances.emergencyFundCurrent);
    const target = given("emergency_fund_target", finances.emergencyFundTarget);
    const has = `Dana daruratmu ${describePrice(finances.emergencyFundCurrent)}`;
    if (cash.reasons.includes("emergency_fund_below_floor")) {
      const floor = moneyFromMinor(cash.emergencyFundFloorMinor);
      return claim("emergency_fund_below_floor", `${has}, di bawah batas paling sedikit ${describePrice(floor)}. Sampai batas itu tercapai, tidak ada yang sebaiknya dibeli.`, current, decided("emergency_fund_floor", cash.emergencyFundFloorMinor), given("monthly_expenses", finances.monthlyExpenses));
    }
    if (cash.emergencyFundGapMinor > 0n) {
      return claim("emergency_fund_below_target", `${has} dari target ${describePrice(finances.emergencyFundTarget)}. Sampai penuh, uang baru hanya diarahkan ke reksa dana pasar uang.`, current, target);
    }
    return claim("emergency_fund_complete", `${has}, sudah mencapai target ${describePrice(finances.emergencyFundTarget)}.`, current, target);
  }

  function classShare(assetClass: AssetClass) {
    const heldMinor = snapshot.portfolio.holdings.reduce((sum, holding) => holding.assetClass === assetClass ? sum + moneyToMinor(holding.value) : sum, 0n);
    const share = formatShare(heldMinor * 100n, portfolioValueMinor, PERCENT_FRACTION_DIGITS);
    return { share, key: fact("asset_class_share", share, "percent", decision.formulaVersion, { key: `asset_class_share:${assetClass}`, subject: assetClass }) };
  }
  function classTarget(assetClass: AssetClass) {
    const target = decision.targetAllocation[assetClass] ?? "0";
    return { target, key: fact("asset_class_target", target, "percent", decision.formulaVersion, { key: `asset_class_target:${assetClass}`, subject: assetClass }) };
  }

  const scoreFact = ({ id, total }: CandidateScore) => fact("score", total, null, SCORE_FORMULA_VERSION, { key: `score:${id}`, instrumentId: id });
  function describeScore(score: CandidateScore): string {
    const peers = scores.filter(({ kind }) => kind === score.kind).length;
    return `mendapat skor ${describeRounded(score.total, 1)} dari 100${peers === 1 ? "" : `, peringkat ${score.rank} dari ${peers} ${KIND_NAMES[score.kind]}`}`;
  }
  function explainScore(id: string): Claim {
    const score = scoreOf.get(id)!;
    const strongest = strongestComponents(score);
    const measured = strongest.flatMap((component) => score.components[component].measures.flatMap(({ factId }) => factId === null ? [] : [factId]));
    return claimAbout(id, "score", `${nameOf(find(id))} ${describeScore(score)}.${strongest.length === 0 ? "" : ` Yang paling mendukung: ${listInWords(strongest.map((component) => COMPONENT_NAMES[component]))}.`}`, scoreFact(score), ...measured);
  }

  function explainPurchase({ candidateId, quantity, grossMinor, limitedBy }: (typeof plan.purchases)[number]): Claim[] {
    const candidate = find(candidateId);
    const share = classShare(candidate.assetClass);
    const target = classTarget(candidate.assetClass);
    const units = `${candidate.assetClass.endsWith("_fund") ? "perkiraan " : ""}${describeNumber(quantity)} unit`;
    return [
      claimAbout(candidateId, "purchase", `${nameOf(candidate)}: ${units} senilai ${describePrice(moneyFromMinor(grossMinor))}. ${ASSET_CLASS_NAMES[candidate.assetClass]} sekarang ${describePercent(share.share)} dari portofoliomu, sedangkan targetnya ${describePercent(target.target)}. Nominalnya tidak lebih besar karena ${CONSTRAINT_REASONS[limitedBy]}.`,
        planned("purchase_amount", grossMinor, candidateId), ...priceFact(candidateId), share.key, target.key),
      explainScore(candidateId),
    ];
  }

  function explainSaving(): Claim[] {
    const { saving } = plan;
    if (saving === null || action === "HOLD" || action === "REVIEW" || action === "INSUFFICIENT_DATA") return [];
    const { minimumMinor, gapMinor, months, candidateId } = saving;
    const pace = months === null ? " Tanpa tambahan bulanan, waktunya tidak bisa diperkirakan."
      : ` Dengan tambahan ${describePrice(finances.monthlyContribution)} per bulan, itu sekitar ${describeMonths(months)}.`;
    const keys = [planned("saving_required", minimumMinor), planned("saving_missing", gapMinor), given("monthly_contribution", finances.monthlyContribution), ...(months === null ? [] : [fact("saving_months", String(months), "months", ALLOCATION_FORMULA_VERSION)])];
    const needed = `${describePrice(moneyFromMinor(minimumMinor))}, dan masih kurang ${describePrice(moneyFromMinor(gapMinor))}.${pace}`;
    return candidateId === null
      ? [claim("saving", `Dana darurat yang harus ada dulu ${needed}`, ...keys)]
      : [claimAbout(candidateId, "saving", `Pembelian terdekat yang sesuai targetmu adalah ${nameOf(find(candidateId))}. Uang yang harus tersedia ${needed}`, ...keys, ...priceFact(candidateId))];
  }

  function explainReview(review: HoldingReview): Claim {
    const holdingName = "instrumentId" in review ? holdingNames.get(review.instrumentId) ?? "Kepemilikan ini" : "";
    const measured = (type: "held_class_share" | "held_issuer_share" | "held_risk_level", id: string, unit: ExplainedFact["unit"], about: Partial<Pick<ExplainedFact, "instrumentId" | "subject">>) => "actual" in review
      ? [fact(type, review.actual, unit, decision.formulaVersion, { key: `${type}:${id}`, ...about }), fact(`${type}_limit`, review.limit, unit, SNAPSHOT_VERSION, { key: `${type}_limit:${id}`, ...about })] : [];
    switch (review.code) {
      case "asset_class_over_limit": return claim(review.code, `${ASSET_CLASS_NAMES[review.assetClass]} sekarang ${describePercent(review.actual)} dari portofoliomu, di atas batasmu ${describePercent(review.limit)}.`, ...measured("held_class_share", review.assetClass, "percent", { subject: review.assetClass }));
      case "issuer_over_limit": return claim(review.code, `Kepemilikan dari ${review.issuer} sekarang ${describePercent(review.actual)} dari portofoliomu, di atas batasmu ${describePercent(review.limit)}.`, ...measured("held_issuer_share", review.issuer, "percent", { subject: review.issuer }));
      case "risk_above_limit": return claimAbout(review.instrumentId, review.code, `Tingkat risiko ${holdingName} adalah ${review.actual}, di atas batasmu ${review.limit}.`, ...measured("held_risk_level", review.instrumentId, "level", { instrumentId: review.instrumentId }));
      case "repaid": return claimAbout(review.instrumentId, review.code, `Pokok ${holdingName} sudah dibayar kembali. Catat pencairannya supaya uangnya terhitung sebagai kas.`);
    }
  }

  function explainAction(): Claim[] {
    const missing = [
      ...(request.assetClasses === null ? [] : ["kelas aset yang kamu pilih"]),
      ...(request.instrumentIds === null ? [] : ["instrumen yang kamu pilih"]),
    ];
    const among = missing.length === 0 ? "" : ` di antara ${listInWords(missing)}`;
    switch (decision.holdReason) {
      case "target_reached": return [claim("target_reached", "Porsi portofoliomu sudah mendekati target, jadi pembelian baru tidak membuatnya lebih sesuai.")];
      case "no_target": return [claim("no_target", `Target alokasimu tidak punya tempat untuk yang bisa dibeli${among}.`)];
      case "nothing_suits": return [claim("nothing_suits", `Tidak ada kandidat${among} yang lolos semua batasmu. Alasannya ada di daftar kandidat.`)];
      case null: break;
    }
    return decision.watched.map(({ candidateId, reason }) => reason === "score_incomplete"
      ? claimAbout(candidateId, "watch_unknown", `${nameOf(find(candidateId))} cocok dengan targetmu, tetapi datanya terlalu sedikit untuk membeli sekarang.`, scoreFact(scoreOf.get(candidateId)!))
      : claimAbout(candidateId, "watch_expensive", `${nameOf(find(candidateId))} cocok dengan targetmu, tetapi menabungnya butuh terlalu lama.`));
  }

  function explainUnjudged(): Claim[] {
    const { unjudged } = decision;
    if (unjudged.length === 0) return action === "INSUFFICIENT_DATA" ? [claim("no_candidates", "Katalog belum punya instrumen dari kelas aset yang ada di targetmu.")] : [];
    return [claim("unjudged", `Belum bisa dinilai karena datanya kurang: ${listNames(unjudged.map((id) => nameOf(find(id))))}.`)];
  }

  const discussed = [...new Set([
    ...plan.purchases.map(({ candidateId }) => candidateId),
    ...decision.watched.map(({ candidateId }) => candidateId),
    ...(action === "ACCUMULATE_CASH" && plan.saving?.candidateId != null ? [plan.saving.candidateId] : []),
  ])];

  function explainRisks(): Claim[] {
    if (discussed.length === 0) return [claim("inflation", KIND_RISKS.cash)];
    const kinds = [...new Set(discussed.map(kindOf))];
    return [
      ...kinds.map((kind: CandidateKind) => claim(kind, KIND_RISKS[kind])),
      ...discussed.flatMap((id): Claim[] => {
        const candidate = find(id);
        const { liquidity, maturityDate } = candidate.facts;
        const type = DRAWDOWNS.find((name) => "value" in (candidate.metrics[name] ?? {}));
        const drawdown = type === undefined ? undefined : candidate.metrics[type];
        const claims: Claim[] = [];
        if (type !== undefined && drawdown !== undefined && "value" in drawdown && drawdown.value.startsWith("-")) {
          const fall = drawdown.value.slice(1);
          const isTooDeep = risk.largestLossPercent !== null && Number(fall) > risk.largestLossPercent;
          claims.push(claimAbout(id, "drawdown", `Dalam ${type === "max_drawdown_3y" ? "3 tahun" : "setahun"} terakhir, ${nameOf(candidate)} pernah turun ${describeRounded(fall, 2)}% dari puncaknya.${isTooDeep ? ` Itu lebih dalam dari penurunan ${risk.largestLossPercent}% setahun yang menurut kuesionermu masih bisa kamu terima.` : ""}`,
            drawdown.factId, ...(isTooDeep ? [fact("largest_accepted_loss", String(risk.largestLossPercent), "percent", SNAPSHOT_VERSION)] : [])));
        }
        if (liquidity?.access === "at_maturity" && maturityDate !== null) claims.push(claimAbout(id, "illiquid", `Uang di ${nameOf(candidate)} baru kembali saat jatuh tempo, ${describeDay(maturityDate)}.`));
        else if (liquidity !== null && liquidity.lockUpMonths > 0) claims.push(claimAbout(id, "illiquid", `Uang di ${nameOf(candidate)} terkunci selama ${describeMonths(liquidity.lockUpMonths)}.`));
        else if (liquidity?.access === "periodic") claims.push(claimAbout(id, "illiquid", `${nameOf(candidate)} hanya bisa dicairkan pada periode tertentu.`));
        if (kindOf(id) === "retail_government_bond") claims.push(claimAbout(id, "offering_window", `Iuno tidak tahu apakah ${nameOf(candidate)} sedang ditawarkan. Periksa dulu masa penawarannya di mitra distribusi.`));
        return claims;
      }),
    ];
  }

  function explainAssumptions(): Claim[] {
    const neededBy = `Uang ini dianggap baru dibutuhkan pada ${describeDay(snapshot.neededBy)}`;
    const source = { goal: `tanggal tujuan ${goal?.name ?? ""}`, request: "jangka waktu yang kamu isi", questionnaire: "jawabanmu di kuesioner risiko" }[snapshot.neededByFrom];
    const targets = (Object.entries(decision.targetAllocation) as [AssetClass, string][]).filter(([, share]) => isPositive(share)).sort(([, left], [, right]) => Number(right) - Number(left));
    const { pricesFrom } = decision;
    const [oldest, newest] = pricesFrom === null ? [] : [pricesFrom.oldest, pricesFrom.newest].map((moment) => describeDay(jakartaDateOf(moment)));
    return [
      claim("needed_by", `${neededBy}, menurut ${source}.`),
      ...(targets.length === 0 ? [] : [claim("target_allocation", `Target alokasi yang dipakai: ${listInWords(targets.map(([assetClass, share]) => `${ASSET_CLASS_NAMES[assetClass].toLowerCase()} ${describePercent(share)}`))}${cash.emergencyFundGapMinor > 0n ? ", karena dana daruratmu didahulukan" : goal === null ? ", gabungan semua tujuan aktifmu" : ""}.`, ...targets.map(([assetClass]) => classTarget(assetClass).key))]),
      ...(oldest === undefined ? [] : [claim("prices_from", oldest === newest ? `Harga yang dipakai tercatat pada ${oldest}.` : `Harga yang dipakai tercatat antara ${oldest} dan ${newest}.`)]),
      ...(limits.settingsVersion > 0 ? [] : [claim("default_limits", "Batas porsi per kelas aset dan penerbit memakai nilai bawaan Iuno, karena kamu belum mengaturnya.")]),
      ...(plan.saving !== null && action === "ACCUMULATE_CASH" ? [claim("saving_pace", "Perkiraan waktu menabung menganggap harga, minimum pembelian, dan tambahan bulananmu tidak berubah.")] : []),
      claim("no_forecast", "Iuno tidak memperkirakan hasil investasi. Kinerja masa lalu tidak menjamin hasil berikutnya."),
    ];
  }

  function explainInvalidation(): Claim[] {
    return [
      ...plan.purchases.flatMap(({ candidateId }): Claim[] => {
        const percent = PRICE_BUFFER_PERCENT[kindOf(candidateId)];
        const { price } = find(candidateId);
        return percent === 0 || price === null ? [] : [claimAbout(candidateId, "price_above_buffer", `Harga ${nameOf(find(candidateId))} naik lebih dari ${percent}% dari ${describePrice(price.unitPrice)}.`, ...priceFact(candidateId))];
      }),
      ...(action === "ACCUMULATE_CASH" && plan.saving?.candidateId != null ? [claimAbout(plan.saving.candidateId, "price_or_minimum_changed", `Harga atau minimum pembelian ${nameOf(find(plan.saving.candidateId))} berubah.`, ...priceFact(plan.saving.candidateId))] : []),
      ...(decision.unjudged.length > 0 || action === "INSUFFICIENT_DATA" ? [claim("data_completed", "Data atau harga yang sekarang kurang sudah dilengkapi.")] : []),
      ...(decision.freshUntil === null ? [] : [claim("prices_outdated", `Harga yang dipakai dianggap terlalu lama setelah ${describeDay(jakartaDateOf(decision.freshUntil))}.`)]),
      claim("profile_changed", "Kondisi keuangan, tujuan, profil risiko, batas, atau portofoliomu berubah."),
      claim("review_due", `Tanggal tinjau ulang ${describeDay(decision.reviewOn)} sudah tiba.`),
    ];
  }

  function summarize(): string {
    const names = (ids: readonly string[]) => listInWords(ids.map((id) => nameOf(find(id))));
    const { saving, purchases } = plan;
    switch (action) {
      case "CONSIDER_BUY": {
        const [gross, total] = [purchases.reduce((sum, { grossMinor }) => sum + grossMinor, 0n), purchases.reduce((sum, { totalMinor }) => sum + totalMinor, 0n)];
        return `Pertimbangkan membeli ${names(purchases.map(({ candidateId }) => candidateId))} senilai ${describePrice(moneyFromMinor(gross))}.${total === gross ? "" : ` Siapkan sampai ${describePrice(moneyFromMinor(total))} untuk biaya dan kemungkinan harga naik.`}`;
      }
      case "ACCUMULATE_CASH": return saving?.candidateId == null
        ? "Dahulukan dana darurat. Simpan uang ini dulu."
        : `Kumpulkan uang dulu. ${nameOf(find(saving.candidateId))} cocok dengan targetmu, tetapi uangnya masih kurang ${describePrice(moneyFromMinor(saving.gapMinor))}.`;
      case "WATCH": return `Jangan membeli dulu. Pantau ${names(decision.watched.map(({ candidateId }) => candidateId))} sampai datanya atau uangnya cukup.`;
      case "REVIEW": {
        const heldBack = behavior.map(({ type }) => type);
        const { length } = decision.reviews;
        const steps = [...(heldBack.includes("budget_drift") ? ["konfirmasi kondisi keuanganmu"] : []), ...(heldBack.includes("risk_drift") ? ["nilai ulang profil risikomu"] : [])];
        const first = steps.length === 0 ? "" : ` Sebelum meminta lagi, ${listInWords(steps)}.`;
        return `Jangan menambah dulu.${first}${length === 0 ? "" : ` Ada ${length} hal di portofoliomu yang perlu kamu tinjau.`}`;
      }
      case "INSUFFICIENT_DATA": return "Datanya belum cukup untuk memberi rekomendasi. Lengkapi data instrumennya, lalu minta lagi.";
      case "HOLD": return "Tidak perlu membeli apa pun sekarang. Simpan uang ini.";
    }
  }

  const rejections = new Set(screening.candidates.flatMap(({ reasons: found }) => found.map(({ code }) => code)));
  const behavior = (snapshot.behaviorSignals ?? []).flatMap(({ id, type }) => {
    // These two hold candidates back; the others only have something to say about buying.
    const playsPart = type === "budget_drift" || type === "risk_drift" ? rejections.has(type) : plan.purchases.length > 0;
    return playsPart ? [{ signalId: id, type, text: SIGNAL_TEXTS[type].inRecommendation }] : [];
  });

  // The order in which facts are first mentioned is the order in which they are listed.
  const reasons = [
    ...plan.purchases.flatMap(explainPurchase),
    ...explainAction(),
    ...explainSaving(),
    ...decision.reviews.map(explainReview),
    explainCash(),
    explainEmergencyFund(),
    ...(plan.purchases.length > 0 && plan.remainingCashMinor > 0n ? [claim("remaining_cash", `Sisa ${describePrice(moneyFromMinor(plan.remainingCashMinor))} tetap disimpan.`, planned("remaining_cash", plan.remainingCashMinor))] : []),
    ...explainUnjudged(),
  ];
  const risks = explainRisks();
  const assumptions = explainAssumptions();
  const alternatives = decision.alternatives.map((id) => {
    const score = scoreOf.get(id)!;
    return { instrumentId: id, text: `${nameOf(find(id))} juga lolos semua batasmu dan ${describeScore(score)}.`, facts: [scoreFact(score)] };
  });
  const invalidationTriggers = explainInvalidation();
  const confidence = decision.confidence.reasons.map((reason) => claim(reason, reason === "candidates_unjudged" && decision.unjudged.length === 0
    ? "Belum ada instrumen yang bisa dinilai di katalog." : CONFIDENCE_TEXTS[reason]));
  return { summary: summarize(), facts: [...facts.values()], reasons, risks, assumptions, alternatives, invalidationTriggers, confidence, behavior };
}

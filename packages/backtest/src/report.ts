import type { ScoreComponent } from "@iuno/domain/scoring";
import type { BacktestReport, Limitation, Spread } from "./backtest.js";
import { MEASURES, type MeasureName } from "./measures.js";
import { MIN_FOLDS, MIN_SHARE_THAT_HOLDS, type NoProposal } from "./walk-forward.js";

const CLASSES: Readonly<Record<string, string>> = {
  money_market_fund: "reksa dana pasar uang", bond_fund: "reksa dana obligasi", equity_fund: "reksa dana saham", equity: "saham", government_bond: "obligasi negara", corporate_bond: "obligasi korporasi", cash: "kas",
};
const COMPONENTS: Readonly<Record<ScoreComponent, string>> = {
  goalFit: "Kesesuaian tujuan", riskFit: "Kesesuaian risiko", liquidityFit: "Likuiditas", diversificationBenefit: "Diversifikasi", quality: "Kualitas", costEfficiency: "Biaya",
};
const NAMES: Readonly<Record<MeasureName, string>> = {
  suitableOrders: "Pembelian sesuai profil dan batas",
  monthsOverLimit: "Bulan dengan porsi di atas batas",
  targetGap: "Jarak dari target alokasi (poin)",
  maxDrawdown: "Penurunan terdalam",
  tradingCost: "Biaya beli dari setoran",
  annualCost: "Biaya produk per tahun",
  rankStability: "Peringkat yang bertahan sebulan",
  annualReturn: "Return per tahun",
};
const LIMITATIONS: Readonly<Record<Limitation, string>> = {
  synthetic: "**Harganya buatan.** Hasil ini menguji apakah aturannya bekerja dan seberapa peka peringkatnya, bukan bobot mana yang menguntungkan. Return di pasar buatan mengikuti rumus pembuatnya.",
  one_market: "Hanya satu masa lalu yang bisa diuji. Masa depan bisa berbeda dari semua periode di dalamnya.",
  few_months: "Keputusannya terlalu sedikit. Hasilnya lebih banyak bercerita tentang periode itu daripada tentang bobotnya.",
  few_instruments: "Ada jenis dengan kurang dari 5 produk, jadi urutannya di jenis itu hampir tidak berarti.",
  nothing_ended: "Tidak ada produk yang tutup atau bangkrut di dalam datanya. Hasilnya kemungkinan terlalu bagus, karena yang gagal tidak ikut.",
  facts_without_history: "Biaya, tingkat risiko, dan syarat produk hanya dikenal seperti sekarang. Sebelum tanggal pemeriksaannya, produk itu dianggap belum bisa dinilai.",
  no_dividends: "Dividen dan kupon tidak tercatat, jadi saham dan obligasi tampak lebih buruk dari kenyataannya.",
  publication_assumed: "Harga yang baru dimasukkan jauh setelah tanggalnya dianggap terbit sehari setelah tanggal itu. Koreksinya baru berlaku sejak diterima.",
  ended_at_last_price: "Produk yang tidak diperdagangkan lagi dihitung dengan harga terakhirnya, padahal yang tersisa bisa kurang dari itu.",
  made_up_investors: "Ketiga investornya contoh. Mereka membeli persis seperti saran, tidak pernah menjual, dan dana daruratnya sudah penuh.",
};
const REASONS: Readonly<Record<NoProposal, string>> = {
  synthetic_data: "datanya buatan",
  too_few_tests: `ujinya kurang dari ${MIN_FOLDS}`,
  does_not_hold: `pilihannya tidak unggul di setidaknya ${Math.round(MIN_SHARE_THAT_HOLDS * 100)}% uji`,
  nothing_better: "tidak ada bobot yang lebih baik dari yang sekarang",
};

const number = (value: number, digits = 1) => new Intl.NumberFormat("id-ID", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
const signed = (points: number) => `${points > 0 ? "+" : "−"}${Math.abs(points)}`;
const day = (date: string) => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(date));
const month = (date: string) => new Intl.DateTimeFormat("id-ID", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(date));
const table = (head: readonly string[], rows: readonly (readonly string[])[]) => [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((row) => `| ${row.join(" | ")} |`)].join("\n");

function describeSpread(name: MeasureName, spread: Spread | null): string {
  if (spread === null) return "–";
  const digits = name === "tradingCost" || name === "annualCost" ? 2 : 1;
  const unit = name === "targetGap" ? "" : "%";
  const middle = `${number(spread.middle, digits)}${unit}`;
  return number(spread.lowest, digits) === number(spread.highest, digits) ? middle : `${middle} (${number(spread.lowest, digits)}–${number(spread.highest, digits)})`;
}

/** "policy-v1-quality-10" as "Kualitas −10". */
function nameOf(strategyId: string, policyVersion: string): string {
  const match = /^(\w+?)([+-]\d+)$/.exec(strategyId.slice(policyVersion.length + 1));
  return match === null ? "Bobot sekarang" : `${COMPONENTS[match[1] as ScoreComponent]} ${signed(Number(match[2]))}`;
}

function describeOutcome({ outcome, final, policyVersion, proposal }: BacktestReport): string {
  if (outcome.proposed === null) return `**Tidak ada usulan bobot baru:** ${outcome.because.map((reason) => REASONS[reason]).join("; ")}. Kebijakan \`${policyVersion}\` tetap dipakai.`;
  const weights = Object.entries(proposal!.weights).map(([component, weight]) => `${COMPONENTS[component as ScoreComponent].toLowerCase()} ${weight}%`).join(", ");
  return `**Usulan: ${nameOf(final.strategyId, policyVersion)}** (${weights}), sebagai versi \`${outcome.proposed}\`. Versi ini belum aktif. Yang memutuskan adalah pemilik.`;
}

/** The report for people, in Markdown. */
export function renderReport(report: BacktestReport): string {
  const { policyVersion, from, to, months, markets, results, sensitivity, refused, folds, limitations } = report;
  const measures = Object.keys(MEASURES) as MeasureName[];
  const counts = markets.length === 1 ? "satu pasar" : `${markets.length} pasar`;
  return [
    "## Kesimpulan",
    describeOutcome(report),
    "Batas kesimpulannya:",
    limitations.map((limitation) => `- ${LIMITATIONS[limitation]}`).join("\n"),
    "## Data",
    `Keputusan bulanan dari ${day(from)} sampai ${day(to)}: ${months} kali per investor, di ${counts}.`,
    table(["Pasar", "Harga sejak", "Produk", "Tidak dijual lagi di akhir"], markets.map(({ name, from: since, instruments, ended }) => [name, day(since), Object.entries(instruments).map(([assetClass, count]) => `${count} ${CLASSES[assetClass] ?? assetClass}`).join(", "), `${ended}, di luar obligasi`])),
    `## Kebijakan ${policyVersion} dan pembandingnya`,
    `${markets.length > 1 ? "Angkanya nilai tengah dari semua pasar; di dalam kurung yang terendah dan tertinggi. " : ""}Return bukan satu-satunya ukuran, dan sengaja ada di baris terakhir.`,
    ...results.flatMap(({ investor, strategies }) => [`### ${investor}`, table(["Ukuran", ...strategies.map(({ name }) => name)], measures.map((name) => [NAMES[name], ...strategies.map((strategy) => describeSpread(name, strategy.measures[name]))]))]),
    "## Kepekaan bobot",
    "Setiap bobot dibuat lebih berat dan lebih ringan, dan selisihnya dibagi ke bobot lain. \"Lebih baik\" dan \"lebih buruk\" menghitung ukuran yang berubah melebihi batas kebetulan, dari semua investor dan pasar.",
    table(["Bobot", "Urutan tetap sama", "Bulan dengan pembelian lain", "Lebih baik", "Lebih buruk"], sensitivity.map(({ component, points, sameOrder, otherPurchases, comparison }) =>
      [`${COMPONENTS[component]} ${signed(points)}`, sameOrder === null ? "–" : `${number(sameOrder)}%`, `${number(otherPurchases)}%`, String(comparison.better), String(comparison.worse)])),
    ...(refused.length === 0 ? [] : [`Tidak diuji karena melanggar aturan kebijakan: ${refused.map(({ component, points }) => `${COMPONENTS[component]} ${signed(points)}`).join(", ")}.`]),
    "## Uji maju",
    folds.length === 0 ? "Datanya terlalu pendek untuk memilih di satu periode dan menguji di periode berikutnya."
      : [
        "Bobot dipilih hanya dari bulan-bulan sebelum periode uji, lalu dibandingkan dengan bobot sekarang di periode uji.",
        table(["Periode uji", "Yang terpilih", "Saat dipilih: baik / buruk", "Saat diuji: baik / buruk", "Bertahan"], folds.map(({ testFrom, testTo, chosen, trained, tested, holds }) =>
          [`${month(testFrom)}–${month(testTo)}`, nameOf(chosen, policyVersion), `${trained.better} / ${trained.worse}`, `${tested.better} / ${tested.worse}`, holds ? "Ya" : "Tidak"])),
      ].join("\n\n"),
  ].join("\n\n");
}

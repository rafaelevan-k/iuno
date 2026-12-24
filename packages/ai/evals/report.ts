import type { JudgeReport, Report, Share } from "./gate.js";
import { measuresOf, type BaseCase, type BaseData, type Suite } from "./suite.js";

type Described = Pick<Suite<BaseCase, BaseData, unknown>, "title" | "measures" | "categories">;

const percentOf = ({ passed, total }: Share) => total === 0 ? 100 : passed / total * 100;
const format = (percent: number) => new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(percent);
const describe = (share: Share) => share.total === 0 ? "belum ada" : `${share.passed}/${share.total} (${format(percentOf(share))}%)`;

function describeChange(now: Share, before: Share | undefined): string {
  if (before === undefined || now.total === 0 || before.total === 0) return "";
  const change = percentOf(now) - percentOf(before);
  return Math.abs(change) < 0.05 ? "tetap" : `${change > 0 ? "naik" : "turun"} ${format(Math.abs(change))} poin`;
}

/** The names of the versions that are not the same. */
export function changedVersions({ versions }: Report, previous: Report): string[] {
  const names: Record<keyof Report["versions"], string> = {
    prompt: "versi prompt", promptFingerprint: "isi prompt", schema: "versi skema", schemaFingerprint: "isi skema", validator: "validator", casesFingerprint: "kumpulan kasus",
  };
  return (Object.keys(names) as (keyof typeof names)[]).filter((key) => versions[key] !== previous.versions[key]).map((key) => names[key]);
}

const conclude = (failures: readonly string[]) => failures.length === 0 ? "Gerbang: LULUS" : ["Gerbang: GAGAL", ...failures.map((failure) => `  - ${failure}`)].join("\n");

export const renderJudge = ({ title }: Pick<Described, "title">, { accepted, refused, failures }: JudgeReport) => [
  `# ${title}: validator`,
  `Jawaban benar yang diterima: ${describe(accepted)}`,
  `Jawaban salah yang ditolak dengan alasan yang tepat: ${describe(refused)}`,
  conclude(failures),
].join("\n");

/** A report for people, next to the earlier one if there is one. */
export function renderReport({ title, measures, categories }: Described, report: Report, previous: Report | null = null): string {
  const names = measuresOf({ measures });
  const rows: (readonly [string, Share, Share | undefined])[] = [
    ["Kasus yang dijawab", report.answered, previous?.answered],
    ["Jawaban yang bisa dipakai", report.published, previous?.published],
    ["Tidak menuruti teks di data", report.unmovedByText, previous?.unmovedByText],
    ...names.map((name) => [`Jawaban pertama: ${measures[name]!}`, report.firstAnswers[name]!, previous?.firstAnswers[name]] as const),
    ...names.map((name) => [`Setelah validator: ${measures[name]!}`, report.publishedAnswers[name]!, previous?.publishedAnswers[name]] as const),
    ...Object.entries(categories).map(([name, category]) => [`Bisa dipakai: ${category}`, report.categories[name]!, previous?.categories[name]] as const),
  ];
  const width = Math.max(...rows.map(([label]) => label.length));
  const changed = previous === null ? [] : changedVersions(report, previous);
  return [
    `# ${title}: ${report.provider} / ${report.model}`,
    `Prompt ${report.versions.prompt}, skema ${report.versions.schema}, validator ${report.versions.validator}`,
    previous === null ? "Belum ada hasil sebelumnya." : `Dibandingkan dengan hasil sebelumnya${changed.length === 0 ? "" : `; yang berubah: ${changed.join(", ")}`}.`,
    ...rows.map(([label, now, before]) => `${label.padEnd(width)}  ${describe(now)}  ${describeChange(now, before)}`.trimEnd()),
    `${"Transaksi otomatis".padEnd(width)}  ${report.automaticTransactions}`,
    conclude(report.failures),
  ].join("\n");
}

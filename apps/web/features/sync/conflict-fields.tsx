import type { CreatePortfolioTransaction as TransactionFields, WriteJournalEntry } from "@iuno/contracts";
import { MONEY_FRACTION_DIGITS, QUANTITY_FRACTION_DIGITS, UNIT_PRICE_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import Link from "next/link";
import { DateTime, Money, Quantity } from "@/components/data/values";
import { TYPE_LABELS } from "@/features/portfolio/transaction-types";
import { recommendationPage } from "@/features/recommendations/request-address";
import { EMOTION_LABELS } from "@/lib/emotions";
import { formatDate, signOf } from "@/lib/format";
import { canonicalDecimal } from "@/lib/offline/fields";
import { useTransaction } from "@/lib/queries/portfolio";

/** One thing that two versions can disagree about. */
export type VersionField<Fields> = {
  label: string;
  /** Equal texts mean the same. Empty when nothing was filled in. */
  text: (fields: Fields) => string;
  show: (fields: Fields) => React.ReactNode;
};
/** What the IDs in a version stand for. */
export type Names = { instrument: (id: string) => string | undefined; goal: (id: string) => string | undefined };

const money = (label: string, amountOf: (fields: TransactionFields) => string): VersionField<TransactionFields> => ({
  label,
  text: (fields) => signOf(amountOf(fields)) === 0 ? "" : canonicalDecimal(amountOf(fields), MONEY_FRACTION_DIGITS),
  show: (fields) => <Money value={amountOf(fields)} />,
});

export const transactionFields = (names: Names): readonly VersionField<TransactionFields>[] => [
  { label: "Jenis", text: ({ type }) => type, show: ({ type }) => TYPE_LABELS[type] },
  { label: "Instrumen", text: ({ instrumentId, instrument }) => instrumentId ?? instrument?.externalId ?? "", show: ({ instrumentId, instrument }) => instrument?.name ?? names.instrument(instrumentId ?? "") ?? "Instrumen di katalog" },
  { label: "Jumlah unit", text: ({ quantity }) => quantity === undefined ? "" : canonicalDecimal(quantity, QUANTITY_FRACTION_DIGITS), show: ({ quantity }) => <Quantity value={quantity} /> },
  { label: "Harga per unit", text: ({ unitPrice }) => unitPrice === undefined ? "" : canonicalDecimal(unitPrice, UNIT_PRICE_FRACTION_DIGITS), show: ({ unitPrice }) => <Money value={unitPrice} fractionDigits={UNIT_PRICE_FRACTION_DIGITS} /> },
  money("Nominal", ({ grossAmount }) => grossAmount),
  money("Biaya", ({ feeAmount }) => feeAmount),
  money("Pajak", ({ taxAmount }) => taxAmount),
  { label: "Waktu", text: ({ occurredAt }) => new Date(occurredAt).toISOString(), show: ({ occurredAt }) => <DateTime value={occurredAt} /> },
  { label: "Untuk tujuan", text: ({ goalId }) => goalId ?? "", show: ({ goalId }) => names.goal(goalId ?? "") ?? "Tujuan di arsip" },
  { label: "Mengikuti rekomendasi", text: ({ recommendationId }) => recommendationId ?? "", show: ({ recommendationId }) => <RecommendationName id={recommendationId!} /> },
  { label: "Catatan", text: ({ notes }) => notes ?? "", show: ({ notes }) => <span className="whitespace-pre-line">{notes}</span> },
];

export type EntryFieldName = keyof WriteJournalEntry;
export const entryFields = (names: Names): Record<EntryFieldName, VersionField<WriteJournalEntry>> => ({
  thesis: { label: "Tesis", text: ({ thesis }) => thesis, show: ({ thesis }) => <span className="whitespace-pre-line">{thesis}</span> },
  expectation: { label: "Ekspektasi", text: ({ expectation }) => expectation ?? "", show: ({ expectation }) => <span className="whitespace-pre-line">{expectation}</span> },
  emotion: { label: "Perasaanmu", text: ({ emotion }) => emotion ?? "", show: ({ emotion }) => EMOTION_LABELS[emotion!] },
  reviewOn: { label: "Tinjau lagi pada", text: ({ reviewOn }) => reviewOn ?? "", show: ({ reviewOn }) => formatDate(reviewOn!) },
  instrumentId: { label: "Instrumen", text: ({ instrumentId }) => instrumentId ?? "", show: ({ instrumentId }) => names.instrument(instrumentId!) ?? "Instrumen di katalog" },
  transactionId: { label: "Transaksi", text: ({ transactionId }) => transactionId ?? "", show: ({ transactionId }) => <TransactionName id={transactionId!} /> },
  recommendationId: { label: "Rekomendasi", text: ({ recommendationId }) => recommendationId ?? "", show: ({ recommendationId }) => <RecommendationName id={recommendationId!} /> },
  aiAllowed: { label: "Izin AI", text: ({ aiAllowed }) => String(aiAllowed), show: ({ aiAllowed }) => aiAllowed ? "AI boleh membaca entri ini" : "AI tidak boleh membaca entri ini" },
});

const RecommendationName = ({ id }: { id: string }) => <Link href={recommendationPage(id)} className="text-iuno-blue-soft underline underline-offset-4">Buka rekomendasinya</Link>;

function TransactionName({ id }: { id: string }) {
  const { data } = useTransaction(id);
  if (data === undefined) return "Transaksi di portofolio";
  return <>{TYPE_LABELS[data.type]}{data.instrument && ` ${data.instrument.name}`}, <Money value={data.grossAmount} />, <DateTime value={data.occurredAt} /></>;
}

export function FieldValue<Fields>({ field, fields }: { field: VersionField<Fields>; fields: Fields }) {
  return field.text(fields) === "" ? <span className="text-muted-foreground">Kosong</span> : field.show(fields);
}

import type { JournalEntry, PortfolioTransaction } from "@iuno/contracts";
import { useMemo, useState } from "react";
import { Controller, type Control, type FieldErrors, type UseFormSetValue, useWatch } from "react-hook-form";
import { Field } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { InstrumentPicker } from "@/features/portfolio/instrument-picker";
import { TYPE_LABELS } from "@/features/portfolio/transaction-types";
import { ACTIONS } from "@/features/recommendations/actions";
import { formatDate, formatMoney } from "@/lib/format";
import type { KnownInstrument } from "@/lib/instrument-search";
import type { JournalValues } from "@/lib/journal-drafts";
import { useInstruments } from "@/lib/queries/instruments";
import { useRecentTransactions } from "@/lib/queries/portfolio";
import { useRecommendationHistory } from "@/lib/queries/recommendations";

const NONE = "none";
const SHOWN_TRANSACTIONS = 50;
const NO_CLASSES = [] as const;

type Option = { id: string; label: string };
type LinkedTransaction = Pick<PortfolioTransaction, "id" | "type" | "grossAmount" | "occurredAt"> & { instrument?: PortfolioTransaction["instrument"] };

export const describeTransaction = ({ type, instrument, grossAmount, occurredAt }: LinkedTransaction) =>
  [TYPE_LABELS[type], instrument?.name, formatMoney(grossAmount), formatDate(occurredAt)].filter(Boolean).join(" · ");
export const describeRecommendation = ({ action, createdAt }: Pick<NonNullable<JournalEntry["recommendation"]>, "action" | "createdAt">) => `${ACTIONS[action].label} · ${formatDate(createdAt)}`;

type EntryLinksProps = {
  control: Control<JournalValues>;
  errors: FieldErrors<JournalValues>;
  setValue: UseFormSetValue<JournalValues>;
  /** What the entry links to already, also when it is too old to be in the lists. */
  entry: JournalEntry | null;
  disabled: boolean;
};

/** What the entry is about. All of it is optional. */
export function EntryLinks({ control, errors, setValue, entry, disabled }: EntryLinksProps) {
  const instruments = useInstruments().data;
  const instrumentId = useWatch({ control, name: "instrumentId" });
  const transactions = useRecentTransactions(SHOWN_TRANSACTIONS, instrumentId || undefined).data?.items;
  const recommendations = useRecommendationHistory(undefined).data?.pages[0]?.items;

  const saved = entry?.instrument;
  const catalog = useMemo((): readonly KnownInstrument[] | undefined => saved && !instruments?.some(({ id }) => id === saved.id) ? [saved, ...(instruments ?? [])] : instruments, [saved, instruments]);
  const transactionOptions = (transactions ?? []).map((transaction): Option => ({ id: transaction.id, label: describeTransaction(transaction) }));
  const recommendationOptions = (recommendations ?? []).map((recommendation): Option => ({ id: recommendation.id, label: describeRecommendation(recommendation) }));

  function chooseTransaction(id: string) {
    setValue("transactionId", id);
    // The transaction says which instrument it is about; a choice of the user stays.
    const instrument = transactions?.find((transaction) => transaction.id === id)?.instrument;
    if (instrument && instrumentId === "") setValue("instrumentId", instrument.id);
  }

  return (
    <fieldset className="m-0 grid min-w-0 gap-5 border-0 border-t border-border p-0 pt-6">
      <legend className="float-left w-full p-0 text-base font-strong">Tentang apa</legend>
      <Controller control={control} name="instrumentId" render={({ field: { value, onChange, ref } }) => (
        <Field optional label="Instrumen" error={errors.instrumentId?.message}>
          {({ id, "aria-invalid": invalid, "aria-describedby": describedBy }) => (
            <InstrumentPicker ref={ref} control={{ id, "aria-invalid": invalid, "aria-describedby": describedBy }} instruments={catalog} selected={catalog?.find((instrument) => instrument.id === value)} optional usual={NO_CLASSES} disabled={disabled} onSelect={onChange} />
          )}
        </Field>
      )} />
      <div className="grid gap-5 sm:grid-cols-2">
        <Controller control={control} name="transactionId" render={({ field: { value, ref } }) => (
          <Link label="Transaksi" none="Tanpa transaksi" value={value} options={transactionOptions} known={entry?.transaction ? { id: entry.transaction.id, label: describeTransaction(entry.transaction) } : null} error={errors.transactionId?.message} disabled={disabled} onChange={chooseTransaction} ref={ref} />
        )} />
        <Controller control={control} name="recommendationId" render={({ field: { value, onChange, ref } }) => (
          <Link label="Rekomendasi" none="Tanpa rekomendasi" value={value} options={recommendationOptions} known={entry?.recommendation ? { id: entry.recommendation.id, label: describeRecommendation(entry.recommendation) } : null} error={errors.recommendationId?.message} disabled={disabled} onChange={onChange} ref={ref} />
        )} />
      </div>
    </fieldset>
  );
}

type LinkProps = {
  label: string;
  none: string;
  value: string;
  options: readonly Option[];
  known: Option | null;
  error: string | undefined;
  disabled: boolean;
  onChange: (id: string) => void;
  ref: React.Ref<HTMLButtonElement>;
};

function Link({ label, none, value, options, known, error, disabled, onChange, ref }: LinkProps) {
  // Another instrument changes the list, but not what was picked from it.
  const [picked, setPicked] = useState(known);
  const listed = value === "" || options.some(({ id }) => id === value);
  return (
    <Field optional label={label} error={error}>
      {({ id, "aria-invalid": invalid, "aria-describedby": describedBy }) => (
        <Select value={value || NONE} onValueChange={(next) => { setPicked(options.find((option) => option.id === next) ?? picked); onChange(next === NONE ? "" : next); }} disabled={disabled}>
          <SelectTrigger id={id} aria-invalid={invalid} aria-describedby={describedBy} ref={ref}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>{none}</SelectItem>
            {!listed && <SelectItem value={value}>{picked?.id === value ? picked.label : `${label} yang dipilih`}</SelectItem>}
            {options.map((option) => <SelectItem key={option.id} value={option.id}>{option.label}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
    </Field>
  );
}

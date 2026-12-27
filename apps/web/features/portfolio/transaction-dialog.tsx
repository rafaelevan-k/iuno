"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { INSTRUMENT_TRANSACTION_TYPES, UNIT_TRANSACTION_TYPES, type CreatePortfolioTransaction, type PortfolioInstrument, type PortfolioTransaction } from "@iuno/contracts";
import { QUANTITY_FRACTION_DIGITS, UNIT_PRICE_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Controller, useForm, useWatch } from "react-hook-form";
import { describeSaved, type SavedOutcome } from "@/components/saved-outcome";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { DecimalInput, MoneyInput } from "@/components/ui/money-input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StepActions } from "@/components/ui/step-actions";
import { Textarea } from "@/components/ui/textarea";
import { describeApiError, fieldErrorsOf, isOutdated } from "@/lib/api/errors";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { focusPageHeading } from "@/lib/focus-heading";
import { formatMoney, signOf } from "@/lib/format";
import { findSimilarInstruments, type KnownInstrument } from "@/lib/instrument-search";
import { usePending, type PendingTransaction } from "@/lib/offline/pending";
import { errorOf, useSaveChange, type Saved } from "@/lib/queries/changes";
import { useGoals } from "@/lib/queries/goals";
import { InstrumentPicker } from "./instrument-picker";
import { calculate, emptyForm, expectedGross, formFollowing, formOf, formOfRequest, newInstrumentKeyOf, toRequest, TRADE_FIELDS, TransactionFormSchema, type FollowedPurchase, type NewInstrument, type TradeField, type TransactionForm } from "./transaction-form";
import { AMOUNT_LABELS, assetClassesOf, isFundType, transactionButtonId, TYPE_GROUPS, TYPE_LABELS, type TransactionType } from "./transaction-types";

/** The form fields that carry the API's names. */
const API_FIELDS = ["type", "instrumentId", "quantity", "unitPrice", "grossAmount", "feeAmount", "taxAmount", "occurredAt", "goalId", "notes"] as const;
/** From top to bottom. Fields that appear later are registered later, so the form cannot tell. */
const VISUAL_ORDER = ["type", "instrumentId", "instrumentName", "instrumentSymbol", "assetClass", "quantity", "unitPrice", "grossAmount", "occurredAt", "feeAmount", "taxAmount", "goalId", "notes"] as const satisfies readonly (keyof TransactionForm)[];
const NO_GOAL = "none";
const validate = zodResolver(TransactionFormSchema);

type TransactionDialogProps = {
  /** The entry to correct, or `null` for a new one. */
  editing: PortfolioTransaction | null;
  /** What was changed about it and is not on the server yet: the form goes on from there. */
  pending?: PendingTransaction | undefined;
  /** Settles a conflict: starts with one version of it, and saves what the user makes of that. */
  settles?: { start: CreatePortfolioTransaction; save: (data: CreatePortfolioTransaction) => Promise<Saved> } | undefined;
  /** Undefined until the catalog has loaded. */
  instruments: PortfolioInstrument[] | undefined;
  /** What a new entry starts with. Not needed when it follows a recommendation. */
  initialType?: TransactionType;
  /** Chosen beforehand, for example because only this goal's entries are on screen. */
  initialGoalId?: string | undefined;
  /** Fills in what an accepted recommendation tells about the purchase. */
  follows?: FollowedPurchase | undefined;
  onClose: () => void;
  onSaved: (outcome: SavedOutcome) => void;
};

/** Records one transaction, or corrects `editing`. */
export function TransactionDialog({ onClose, ...form }: TransactionDialogProps) {
  // Whatever had the focus gets it back: there are several ways to get here.
  const [opener] = useState(() => typeof document === "undefined" ? null : document.activeElement);
  const [saving, setSaving] = useState(false);
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent
        // A click next to the dialog must not throw away what was typed.
        onInteractOutside={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // A correction starts in the panel of its row, which has closed by now.
          const row = form.editing && document.getElementById(transactionButtonId(form.editing.id));
          // What was corrected before it was sent is gone from the list by then.
          const target = row ?? opener;
          if (target instanceof HTMLElement && target.isConnected) target.focus();
          else focusPageHeading();
        }}
      >
        <TransactionFields {...form} onSavingChange={setSaving} />
      </DialogContent>
    </Dialog>
  );
}

function TransactionFields({ editing, pending, settles, instruments, initialType = "cash_deposit", initialGoalId, follows, onSaved, onSavingChange }: Omit<TransactionDialogProps, "onClose"> & { onSavingChange: (saving: boolean) => void }) {
  const save = useSaveChange(settles && ((data) => settles.save(data as CreatePortfolioTransaction)));
  const goals = useGoals().data;
  // It can be sent while the form is open, and then the form still changes the same thing.
  const [earlier] = useState(pending);
  const [start] = useState(settles?.start ?? (earlier?.kind === "delete" ? null : earlier?.data ?? null));
  const [newInstrumentKey] = useState(() => newInstrumentKeyOf(start?.instrument));
  const [refusal] = useState(() => earlier?.problem ? errorOf(earlier.problem) : null);
  const [refused] = useState(() => Object.fromEntries(fieldErrorsOf(refusal, API_FIELDS).map(({ name, message }) => [name, { type: "server", message }])));
  const { control, register, handleSubmit, getValues, setValue, setError, clearErrors, setFocus, formState: { errors, isSubmitted } } = useForm<TransactionForm>({
    defaultValues: start !== null ? formOfRequest(start) : editing !== null ? formOf(editing) : follows ? formFollowing(follows, initialGoalId) : emptyForm(initialType, initialGoalId),
    errors: refused,
    resolver: validate,
    shouldFocusError: false,
  });
  const form = useWatch({ control }) as TransactionForm;
  const { type } = form;
  /** The figure that follows from the other two, until someone types it. */
  const [calculated, setCalculated] = useState<TradeField | null>(null);

  const busy = save.isPending;
  useEffect(() => onSavingChange(busy), [busy, onSavingChange]);
  const needsInstrument = INSTRUMENT_TRANSACTION_TYPES.has(type);
  const needsUnits = UNIT_TRANSACTION_TYPES.has(type);
  // They change nothing for cash and for a separate fee or tax, but an old entry can have them.
  const hasDeductions = needsInstrument || [editing?.feeAmount, editing?.taxAmount].some((amount) => signOf(amount) !== 0);
  const isFund = isFundType(type);
  const usual = assetClassesOf(type);
  // The entry's own instrument is known, also while the catalog is not.
  const known = editing?.instrument ?? follows?.instrument;
  // New ones that wait to be sent with another transaction can be used again.
  const waiting = usePending();
  const entityId = earlier?.entityId ?? editing?.id ?? null;
  const queued = useMemo(() => waiting.flatMap((item): NewInstrument[] => item.entity === "transaction" && item.entityId !== entityId && item.data?.instrument ? [item.data.instrument] : []), [waiting, entityId]);
  const [chosenQueued, setChosenQueued] = useState<NewInstrument[]>([]);
  const catalog = useMemo((): readonly KnownInstrument[] | undefined => {
    const extra: KnownInstrument[] = [...(known ? [known] : []), ...[...queued, ...chosenQueued].map(({ externalId, assetClass, name, symbol }) => ({ id: externalId, assetClass, name, symbol: symbol ?? null }))];
    const added = extra.filter(({ id }, index) => !instruments?.some((item) => item.id === id) && extra.findIndex((item) => item.id === id) === index);
    return added.length > 0 ? [...added, ...(instruments ?? [])] : instruments;
  }, [known, queued, chosenQueued, instruments]);
  const { same, similar } = useMemo(() => form.isNewInstrument ? findSimilarInstruments({ name: form.instrumentName, symbol: form.instrumentSymbol }, catalog ?? []) : { same: undefined, similar: [] }, [form.isNewInstrument, form.instrumentName, form.instrumentSymbol, catalog]);
  const mismatch = expectedGross(form);

  const sending = useRef(false);
  const outcome = useRef<HTMLDivElement>(null);
  const failure = save.error ?? (save.isIdle ? refusal : null);
  const generalFailure = failure !== null && fieldErrorsOf(failure, API_FIELDS).length === 0
    ? settles && isOutdated(failure) ? "Versi di server baru saja berubah lagi. Isianmu masih ada; simpan lagi untuk memakainya." : describeApiError(failure)
    : null;
  useEffect(() => { if (generalFailure !== null) outcome.current?.scrollIntoView({ block: "nearest" }); }, [generalFailure]);

  // Only now, because the fields cannot take the focus while it is being saved.
  useEffect(() => {
    const [rejected] = fieldErrorsOf(save.error, API_FIELDS);
    if (rejected) setFocus(rejected.name);
  }, [save.error, setFocus]);

  function changeType(next: TransactionType) {
    setValue("type", next);
    if (!assetClassesOf(next).includes(getValues("assetClass"))) setValue("assetClass", assetClassesOf(next)[0] ?? "equity");
    clearErrors();
  }

  /** Two of the figures tell the third, unless that was typed too. */
  function changeFigure(changed: TradeField, value: string) {
    setValue(changed, value, { shouldValidate: isSubmitted });
    if (!needsUnits) return;
    const follower = TRADE_FIELDS.find((field) => field !== changed && (field === calculated || getValues(field) === ""));
    const others = TRADE_FIELDS.filter((field) => field !== changed && field !== follower);
    if (follower === undefined || others.some((field) => getValues(field) === "")) {
      if (calculated === changed) setCalculated(null);
      return;
    }
    const result = calculate(follower, getValues());
    setValue(follower, result, { shouldValidate: isSubmitted });
    setCalculated(result === "" && calculated !== follower ? null : follower);
  }

  function selectInstrument(id: string) {
    // The search field only exists while nothing is chosen, and the button that was pressed is gone.
    flushSync(() => {
      setValue("isNewInstrument", false);
      setValue("instrumentId", id);
      setChosenQueued(queued.filter(({ externalId }) => externalId === id));
      clearErrors(["instrumentId", "instrumentName"]);
    });
    if (id === "") setFocus("instrumentId");
    else document.getElementById(CHOSEN)?.focus();
  }

  function recordNewInstrument(name: string) {
    flushSync(() => {
      setValue("instrumentId", "");
      setValue("instrumentName", name);
      setValue("isNewInstrument", true);
      clearErrors("instrumentId");
    });
    setFocus("instrumentName");
  }

  function submit(values: TransactionForm) {
    // Checking the form takes a moment, so a second press can come before the button is disabled.
    if (sending.current) return;
    if (same) return setError("instrumentName", { message: `Instrumen ini sudah ada di katalog sebagai ${same.name}.` }, { shouldFocus: true });
    const data = toRequest({ ...values, ...(hasDeductions ? {} : { feeAmount: "", taxAmount: "" }) }, newInstrumentKey, [...queued, ...chosenQueued]);
    sending.current = true;
    save.mutate({ entity: "transaction", entityId, seen: editing ?? earlier?.seen ?? null, after: earlier && { id: earlier.id, data: start }, data }, {
      onSuccess: (saved) => onSaved(describeSaved(saved, { title: "Perubahan tersimpan", description: settles ? "Versi yang kamu tulis sekarang dipakai." : isNew ? "Transaksi ditambahkan ke ledger." : "Koreksi tersimpan, dan versi sebelumnya tetap ada di riwayat." })),
      onError: (reason) => {
        for (const { name, message } of fieldErrorsOf(reason, API_FIELDS)) setError(name, { message });
      },
      onSettled: () => { sending.current = false; },
    });
  }

  const isNew = !settles && editing === null && (earlier?.seen ?? null) === null;
  const hintOf = (field: TradeField, hint?: string) => needsUnits && calculated === field ? "Dihitung dari dua isian lain. Ubah kalau catatanmu berbeda." : hint;
  const figure = (name: TradeField, label: string, hint: string | undefined, fractionDigits: number) => (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Field label={label} hint={hintOf(name, hint)} error={errors[name]?.message}>
          {(props) => <DecimalInput {...props} {...field} fractionDigits={fractionDigits} onChange={(value) => changeFigure(name, value)} readOnly={busy} />}
        </Field>
      )}
    />
  );

  return (
    <form noValidate className="grid gap-6" onSubmit={(event) => void handleSubmit(submit, (invalid) => {
      const first = VISUAL_ORDER.find((name) => invalid[name] !== undefined);
      if (first) setFocus(first);
    })(event)}>
      <DialogHeader>
        <DialogTitle>{settles ? "Tulis versi yang benar" : !isNew ? "Koreksi transaksi" : earlier ? "Perbaiki transaksi" : "Catat transaksi"}</DialogTitle>
        <DialogDescription>Catat yang sudah terjadi di bank, broker, atau agen reksa danamu. Iuno tidak menjalankan transaksi.{follows && " Isian awalnya berasal dari rekomendasi yang kamu terima. Lengkapi unit, harga, dan biayanya sesuai bukti transaksimu."}</DialogDescription>
      </DialogHeader>

      <div className="grid gap-5 sm:grid-cols-2">
        <Controller
          control={control}
          name="type"
          render={({ field: { value, onBlur, ref } }) => (
            <Field label="Jenis transaksi" error={errors.type?.message} className="sm:col-span-2">
              {({ id, "aria-invalid": invalid, "aria-describedby": describedBy }) => (
                <Select value={value} onValueChange={(next) => changeType(next as TransactionType)} disabled={busy}>
                  <SelectTrigger id={id} aria-invalid={invalid} aria-describedby={describedBy} ref={ref} onBlur={onBlur}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {TYPE_GROUPS.map(({ label, types }) => <SelectGroup key={label}><SelectLabel>{label}</SelectLabel>{types.map((option) => <SelectItem key={option} value={option}>{TYPE_LABELS[option]}</SelectItem>)}</SelectGroup>)}
                  </SelectContent>
                </Select>
              )}
            </Field>
          )}
        />

        {needsInstrument && !form.isNewInstrument && (
          <Controller
            control={control}
            name="instrumentId"
            render={({ field: { value, ref } }) => (
              <Field label="Instrumen" error={errors.instrumentId?.message} className="sm:col-span-2">
                {({ id, "aria-invalid": invalid, "aria-describedby": describedBy }) => (
                  <div id={CHOSEN} tabIndex={-1} className="rounded-md outline-none">
                    <InstrumentPicker ref={ref} control={{ id, "aria-invalid": invalid, "aria-describedby": describedBy }} instruments={catalog} selected={catalog?.find((item) => item.id === value)} usual={usual} disabled={busy} onSelect={selectInstrument} onNew={recordNewInstrument} />
                  </div>
                )}
              </Field>
            )}
          />
        )}

        {needsInstrument && form.isNewInstrument && (
          <fieldset className="m-0 grid min-w-0 gap-5 rounded-lg border border-border p-4 sm:col-span-2 sm:grid-cols-2">
            <legend className="px-1 text-sm font-strong">Instrumen baru</legend>
            <Field label="Nama instrumen" hint="Tulis lengkap seperti di laporanmu." error={errors.instrumentName?.message} className="sm:col-span-2">
              {(props) => <Input {...props} maxLength={160} autoComplete="off" readOnly={busy} {...register("instrumentName")} />}
            </Field>
            {(same || similar.length > 0) && (
              <div role="status" className="grid gap-3 rounded-md bg-warning/10 p-3 text-sm sm:col-span-2">
                <p className="m-0">{same ? "Instrumen ini sudah ada di katalog:" : "Mirip dengan yang sudah ada. Pakai yang sama supaya modal dan laba/ruginya tidak terpecah:"}</p>
                <ul className="m-0 grid list-none gap-2 p-0">{(same ? [same] : similar.slice(0, 3)).map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 wrap-anywhere">{item.name}{item.symbol && ` (${item.symbol})`}</span><Button variant="secondary" disabled={busy} aria-label={`Pakai ${item.name}`} onClick={() => selectInstrument(item.id)}>Pakai ini</Button></li>
                ))}</ul>
              </div>
            )}
            <Field optional label="Kode" hint="Misalnya BBCA." error={errors.instrumentSymbol?.message}>
              {(props) => <Input {...props} maxLength={32} autoComplete="off" className="uppercase" readOnly={busy} {...register("instrumentSymbol")} />}
            </Field>
            <Controller
              control={control}
              name="assetClass"
              render={({ field: { value, onChange, onBlur, ref } }) => (
                <Field label="Kelas aset" hint="Menentukan cara menghitung risikonya." error={errors.assetClass?.message}>
                  {({ id, "aria-invalid": invalid, "aria-describedby": describedBy }) => (
                    <Select value={value} onValueChange={onChange} disabled={busy}>
                      <SelectTrigger id={id} aria-invalid={invalid} aria-describedby={describedBy} ref={ref} onBlur={onBlur}><SelectValue /></SelectTrigger>
                      <SelectContent>{usual.map((option) => <SelectItem key={option} value={option}>{ASSET_CLASS_LABELS[option]}</SelectItem>)}</SelectContent>
                    </Select>
                  )}
                </Field>
              )}
            />
            <Button variant="ghost" disabled={busy} className="justify-self-start sm:col-span-2" onClick={() => selectInstrument("")}>Cari di katalog lagi</Button>
          </fieldset>
        )}

        {needsUnits && <>
          {figure("quantity", "Jumlah unit", undefined, QUANTITY_FRACTION_DIGITS)}
          {figure("unitPrice", isFund ? "NAB per unit" : "Harga per unit", isFund ? "Lengkap dengan desimalnya." : undefined, UNIT_PRICE_FRACTION_DIGITS)}
        </>}
        <Controller
          control={control}
          name="grossAmount"
          render={({ field }) => (
            <Field label={AMOUNT_LABELS[type]} hint={hintOf("grossAmount", needsInstrument ? "Sebelum biaya dan pajak." : undefined)} error={errors.grossAmount?.message}>
              {(props) => <>
                <MoneyInput {...props} {...field} onChange={(value) => changeFigure("grossAmount", value)} readOnly={busy} />
                {mismatch !== null && (
                  <div className="grid justify-items-start gap-2 text-sm">
                    {!errors.grossAmount && <p role="status" className="m-0 text-warning">Unit × harga hasilnya {formatMoney(mismatch)}.</p>}
                    <Button variant="secondary" disabled={busy} onClick={() => { setValue("grossAmount", mismatch, { shouldValidate: true }); setFocus("grossAmount"); }}>Pakai {formatMoney(mismatch)}</Button>
                  </div>
                )}
              </>}
            </Field>
          )}
        />
        <Field label="Waktu transaksi (WIB)" error={errors.occurredAt?.message}>
          {(props) => <Input {...props} type="datetime-local" readOnly={busy} {...register("occurredAt")} />}
        </Field>
        {hasDeductions && (["feeAmount", "taxAmount"] as const).map((name) => (
          <Controller
            key={name}
            control={control}
            name={name}
            render={({ field }) => (
              <Field optional label={name === "feeAmount" ? "Biaya" : "Pajak"} error={errors[name]?.message}>
                {(props) => <MoneyInput {...props} {...field} readOnly={busy} />}
              </Field>
            )}
          />
        ))}
        <Controller
          control={control}
          name="goalId"
          render={({ field: { value, onChange, onBlur, ref } }) => (
            <Field optional label="Untuk tujuan" hint="Transaksi yang ditautkan menambah progres tujuannya." error={errors.goalId?.message} className="sm:col-span-2">
              {({ id, "aria-invalid": invalid, "aria-describedby": describedBy }) => (
                <Select value={value || NO_GOAL} onValueChange={(next) => onChange(next === NO_GOAL ? "" : next)} disabled={busy}>
                  <SelectTrigger id={id} aria-invalid={invalid} aria-describedby={describedBy} ref={ref} onBlur={onBlur}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_GOAL}>Tidak ditautkan</SelectItem>
                    {value !== "" && !goals?.some((goal) => goal.id === value) && <SelectItem value={value}>{goals === undefined ? "Tujuan yang sekarang" : "Tujuan di arsip"}</SelectItem>}
                    {goals?.map((goal) => <SelectItem key={goal.id} value={goal.id}>{goal.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            </Field>
          )}
        />
        <Field optional label="Catatan" error={errors.notes?.message} className="sm:col-span-2">
          {(props) => <Textarea {...props} maxLength={500} readOnly={busy} {...register("notes")} />}
        </Field>
      </div>

      <div ref={outcome}>
        <StepActions pending={busy} savesOffline={!settles} error={generalFailure}>
          <DialogClose asChild><Button variant="ghost" disabled={busy}>Batal</Button></DialogClose>
          <Button type="submit" size="lg" disabled={busy}>{busy ? "Menyimpan…" : settles ? "Pakai versi ini" : isNew ? "Simpan transaksi" : "Simpan koreksi"}</Button>
        </StepActions>
      </div>
    </form>
  );
}

const CHOSEN = "chosen-instrument";

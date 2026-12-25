"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { CorporateAction, Instrument, RecordCorporateAction } from "@iuno/contracts";
import { UNIT_PRICE_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { Controller, useForm, useWatch, type Control } from "react-hook-form";
import { Figure } from "@/components/data/figure";
import { Money, Quantity } from "@/components/data/values";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { DecimalInput } from "@/components/ui/money-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StepActions } from "@/components/ui/step-actions";
import { describeApiError, fieldErrorsOf } from "@/lib/api/errors";
import { formatDate, todayInJakarta } from "@/lib/format";
import { useRecordCorporateAction } from "@/lib/queries/corporate-actions";
import { usePortfolioSummaryAt } from "@/lib/queries/portfolio";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { ACTION_LABELS, ActionFormSchema, actionTypesOf, effectOn, emptyAction, FRACTION_RULES, momentBefore, toRecordedAction, type ActionFormValues } from "./corporate-action-form-values";

const FIELDS = ["type", "effectiveDate", "unitsBefore", "unitsAfter", "fractionRule", "principalPerUnit", "source"] as const;

/** What the two numbers of the ratio are called in an announcement. */
const RATIO_LABELS = {
  stock_split: ["Jumlah unit sebelum", "Menjadi", "Untuk split 1:5, isi 1 dan 5."],
  reverse_split: ["Jumlah unit sebelum", "Menjadi", "Untuk reverse split 10:1, isi 10 dan 1."],
  bonus_shares: ["Setiap memegang", "Mendapat bonus", "Untuk satu saham bonus per sepuluh saham, isi 10 dan 1."],
  unit_distribution: ["Jumlah unit sebelum", "Menjadi", "Ikuti rasio dari manajer investasi. Kalau kamu menerima uang, catat sebagai dividen, bukan di sini."],
} as const;

function DecimalField({ control, name, label, prefix, busy }: { control: Control<ActionFormValues>; name: "unitsBefore" | "unitsAfter" | "principalPerUnit"; label: string; prefix?: string; busy: boolean }) {
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => (
      <Field label={label} error={fieldState.error?.message}>{(props) => <DecimalInput {...props} {...field} {...(prefix ? { prefix } : {})} fractionDigits={UNIT_PRICE_FRACTION_DIGITS} readOnly={busy} />}</Field>
    )} />
  );
}

/** The same calculation as the API, on what was held just before the action. */
function Effect({ instrumentId, action }: { instrumentId: string; action: RecordCorporateAction }) {
  const upcoming = action.effectiveDate > todayInJakarta();
  const { data, error } = usePortfolioSummaryAt(upcoming ? undefined : momentBefore(action.effectiveDate), true);
  const holding = data?.holdings.find(({ instrument }) => instrument.id === instrumentId);
  const when = upcoming ? "sekarang" : `sebelum ${formatDate(action.effectiveDate)}`;
  const effect = holding && effectOn(holding, action);
  return (
    <section aria-label="Pengaruh ke kepemilikanmu" aria-live="polite" aria-busy={!data && !error} className="grid gap-4 rounded-xl bg-crater/50 p-4 text-sm leading-relaxed">
      {error ? <p className="m-0 text-muted-foreground">Pengaruhnya belum dapat dihitung. {describeApiError(error)}</p>
        : !data ? <p className="m-0 text-muted-foreground">Menghitung pengaruhnya…</p>
        : !holding || !effect ? <p className="m-0 text-muted-foreground">Kamu tidak memiliki instrumen ini {when}, jadi unitmu tidak berubah. Riwayat harganya tetap disesuaikan.</p>
        : effect.kind === "repaid" ? (
          <>
            <p className="m-0 text-muted-foreground">Dari <Quantity value={holding.quantity} /> yang kamu miliki {when}:</p>
            <dl className="m-0 grid gap-4 xs:grid-cols-2">
              <Figure term="Pokok yang akan kamu terima" className="text-base"><Money value={effect.amount} /></Figure>
              <Figure term="Modal" className="text-base"><Money value={holding.costBasis} /></Figure>
            </dl>
            <p className="m-0 text-muted-foreground">Kas belum bertambah. Setelah uangnya masuk, catat sebagai transaksi jual.</p>
          </>
        ) : (
          <>
            <p className="m-0 text-muted-foreground">Dari yang kamu miliki {when}:</p>
            <dl className="m-0 grid gap-4">
              <Figure term="Unit" className="text-base"><Quantity value={holding.quantity} /> <span aria-hidden="true">→</span><span className="sr-only">menjadi</span> <Quantity value={effect.unitsAfter} /></Figure>
              <Figure term="Biaya rata-rata per unit" className="text-base"><Money value={effect.averageBefore} fractionDigits={4} /> <span aria-hidden="true">→</span><span className="sr-only">menjadi</span> <Money value={effect.averageAfter} fractionDigits={4} /></Figure>
              <Figure term="Modal" note="Tidak berubah" className="text-base"><Money value={holding.costBasis} /></Figure>
            </dl>
          </>
        )}
    </section>
  );
}

/** Records one action. Belongs in a dialog, which its title names. */
export function CorporateActionForm({ instrument, onSaved }: { instrument: Instrument; onSaved: (action: CorporateAction) => void }) {
  const record = useRecordCorporateAction();
  const keyFor = useIdempotencyKey();
  const types = actionTypesOf(instrument.assetClass);
  const { control, register, handleSubmit, setError, clearErrors, formState: { errors } } = useForm<ActionFormValues>({ defaultValues: emptyAction(instrument), resolver: zodResolver(ActionFormSchema) });
  const values = useWatch({ control }) as ActionFormValues;
  const { type } = values;
  const busy = record.isPending;
  // The source changes nothing about the units, so the effect does not wait for it.
  const complete = ActionFormSchema.safeParse({ ...values, source: "belum diisi" });
  const [before, after, hint] = type === "bond_maturity" ? [] : RATIO_LABELS[type];

  function submit(form: ActionFormValues) {
    const input = toRecordedAction(form);
    record.mutate({ instrumentId: instrument.id, input, idempotencyKey: keyFor(input) }, {
      onSuccess: onSaved,
      onError: (reason) => { for (const { name, message } of fieldErrorsOf(reason, FIELDS)) setError(name, { message }, { shouldFocus: true }); },
    });
  }

  return (
    <form noValidate className="grid gap-6" onSubmit={(event) => void handleSubmit(submit)(event)}>
      <div className="grid gap-2">
        <DialogTitle className="pr-12">{types.length === 1 ? `Catat ${ACTION_LABELS[type].toLowerCase()}` : "Catat aksi korporasi"}</DialogTitle>
        <DialogDescription className="wrap-anywhere">{instrument.name}. {type === "bond_maturity" ? "Setelah tanggal ini, obligasi dinilai sebesar pokoknya." : "Jumlah unit berubah, sedangkan modalmu tetap."}</DialogDescription>
      </div>
      {types.length > 1 && (
        <Controller control={control} name="type" render={({ field }) => (
          <Field label="Jenis" error={errors.type?.message}>
            {(props) => (
              <Select value={field.value} disabled={busy} onValueChange={(value) => { field.onChange(value); clearErrors(); }}>
                <SelectTrigger id={props.id} aria-invalid={props["aria-invalid"]} aria-describedby={props["aria-describedby"]} ref={field.ref} onBlur={field.onBlur}><SelectValue /></SelectTrigger>
                <SelectContent>{types.map((value) => <SelectItem key={value} value={value}>{ACTION_LABELS[value]}</SelectItem>)}</SelectContent>
              </Select>
            )}
          </Field>
        )} />
      )}
      <Field label={type === "bond_maturity" ? "Tanggal jatuh tempo" : "Tanggal efektif"} hint={type === "bond_maturity" ? undefined : "Hari pertama yang memakai jumlah unit baru. Boleh tanggal yang belum tiba."} error={errors.effectiveDate?.message}>
        {(props) => <Input {...props} type="date" readOnly={busy} {...register("effectiveDate")} />}
      </Field>
      {type === "bond_maturity" ? <DecimalField control={control} name="principalPerUnit" label="Pokok per unit" prefix="Rp" busy={busy} /> : (
        <fieldset className="m-0 grid gap-3 border-0 p-0">
          <legend className="p-0 text-sm font-strong">Rasio</legend>
          <p className="m-0 text-xs leading-relaxed text-muted-foreground">{hint}</p>
          <div className="grid items-start gap-4 xs:grid-cols-2">
            <DecimalField control={control} name="unitsBefore" label={before!} busy={busy} />
            <DecimalField control={control} name="unitsAfter" label={after!} busy={busy} />
          </div>
        </fieldset>
      )}
      {instrument.assetClass === "equity" && (
        <Controller control={control} name="fractionRule" render={({ field }) => (
          <Field label="Pecahan sisa" hint="Yang terjadi kalau hasilnya bukan saham utuh. Ikuti pengumuman emiten; kalau pecahannya dibayar tunai, pilih yang pertama lalu catat penjualannya.">
            {(props) => (
              <Select value={field.value} disabled={busy} onValueChange={field.onChange}>
                <SelectTrigger id={props.id} aria-invalid={props["aria-invalid"]} aria-describedby={props["aria-describedby"]} ref={field.ref} onBlur={field.onBlur}><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(FRACTION_RULES).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
              </Select>
            )}
          </Field>
        )} />
      )}
      <Field label="Sumber" hint="Misalnya pengumuman BEI atau surat dari manajer investasi." error={errors.source?.message}>{(props) => <Input {...props} maxLength={200} autoComplete="off" readOnly={busy} {...register("source")} />}</Field>
      {complete.success && <Effect instrumentId={instrument.id} action={toRecordedAction(complete.data)} />}
      <StepActions pending={busy} error={record.error ? describeApiError(record.error) : null}>
        <DialogClose asChild><Button variant="ghost" disabled={busy}>Batal</Button></DialogClose>
        <OnlineButton type="submit" size="lg" disabled={busy}>{busy ? "Menyimpan…" : "Simpan"}</OnlineButton>
      </StepActions>
    </form>
  );
}

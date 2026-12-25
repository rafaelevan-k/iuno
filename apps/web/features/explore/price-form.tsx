"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { Instrument, PriceSnapshot } from "@iuno/contracts";
import { UNIT_PRICE_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { DecimalInput } from "@/components/ui/money-input";
import { StepActions } from "@/components/ui/step-actions";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError, fieldErrorsOf } from "@/lib/api/errors";
import { isFund } from "@/lib/asset-classes";
import { signOf, todayInJakarta } from "@/lib/format";
import { useRecordPrice } from "@/lib/queries/prices";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";

const FormSchema = z.object({
  date: z.string().min(1, "Isi tanggal harganya.").refine((date) => date <= todayInJakarta(), "Tanggal ini belum terjadi."),
  unitPrice: z.string().refine((value) => value !== "" && signOf(value) > 0, "Isi harga lebih dari nol."),
  source: z.string().trim().min(2, "Tulis dari mana harga ini, misalnya situs manajer investasi.").max(200, "Paling panjang 200 karakter."),
});
type Values = z.infer<typeof FormSchema>;
const FIELDS = ["date", "unitPrice", "source"] as const;

/** Why the API wants somebody to look again before it stores this price. */
const warningsOf = (error: unknown) => error instanceof IunoApiError && error.code === "CONFIRMATION_REQUIRED" ? error.problem?.errors?.map(({ message }) => message) ?? [] : null;

/** Records one price. Belongs in a dialog, which its title names. */
export function PriceForm({ instrument, onSaved }: { instrument: Instrument; onSaved: (price: PriceSnapshot) => void }) {
  const record = useRecordPrice();
  const keyFor = useIdempotencyKey();
  const term = isFund(instrument.assetClass) ? "NAB per unit" : "Harga per unit";
  const { control, register, handleSubmit, setError, formState: { errors } } = useForm<Values>({
    defaultValues: { date: todayInJakarta(), unitPrice: "", source: instrument.price?.source ?? "" },
    resolver: zodResolver(FormSchema),
  });
  const values = useWatch({ control });
  const busy = record.isPending;
  const sent = record.variables?.input;
  // A confirmation is for the price that was checked, not for what was typed after it.
  const warnings = sent && FIELDS.every((name) => sent[name] === (name === "source" ? values.source?.trim() : values[name])) ? warningsOf(record.error) : null;

  function submit(form: Values) {
    const input = { instrumentId: instrument.id, ...form, acceptWarnings: warnings !== null };
    record.mutate({ input, idempotencyKey: keyFor(input) }, {
      onSuccess: onSaved,
      onError: (reason) => { if (warningsOf(reason) === null) for (const { name, message } of fieldErrorsOf(reason, FIELDS)) setError(name, { message }, { shouldFocus: true }); },
    });
  }

  return (
    <form noValidate className="grid gap-6" onSubmit={(event) => void handleSubmit(submit)(event)}>
      <div className="grid gap-2">
        <DialogTitle className="pr-12">Catat {isFund(instrument.assetClass) ? "NAB" : "harga"}</DialogTitle>
        <DialogDescription className="wrap-anywhere">{instrument.name}. Kalau tanggal ini sudah punya harga, yang baru menjadi koreksinya dan yang lama tetap tersimpan di riwayat.</DialogDescription>
      </div>
      <Field label="Tanggal harga" error={errors.date?.message}>{(props) => <Input {...props} type="date" max={todayInJakarta()} readOnly={busy} {...register("date")} />}</Field>
      <Controller control={control} name="unitPrice" render={({ field, fieldState }) => (
        <Field label={term} hint="Lengkap dengan desimalnya." error={fieldState.error?.message}>{(props) => <DecimalInput {...props} {...field} prefix="Rp" fractionDigits={UNIT_PRICE_FRACTION_DIGITS} readOnly={busy} />}</Field>
      )} />
      <Field label="Sumber" hint="Misalnya situs manajer investasi atau aplikasi sekuritas." error={errors.source?.message}>{(props) => <Input {...props} maxLength={200} autoComplete="off" readOnly={busy} {...register("source")} />}</Field>
      {warnings && (
        <div role="alert" className="grid gap-2 rounded-xl bg-warning/10 p-4 text-sm leading-relaxed">
          <strong className="font-strong">Harga ini terlihat tidak wajar</strong>
          <ul className="m-0 grid list-disc gap-1 pl-5">{warnings.map((message) => <li key={message}>{message}</li>)}</ul>
          <p className="m-0">Belum ada yang disimpan. Kalau memang benar, simpan lagi untuk mengonfirmasi.</p>
        </div>
      )}
      <StepActions pending={busy} error={record.error && warningsOf(record.error) === null ? describeApiError(record.error) : null}>
        <DialogClose asChild><Button variant="ghost" disabled={busy}>Batal</Button></DialogClose>
        <OnlineButton type="submit" size="lg" disabled={busy}>{busy ? "Menyimpan…" : warnings ? "Harga sudah benar, simpan" : "Simpan harga"}</OnlineButton>
      </StepActions>
    </form>
  );
}

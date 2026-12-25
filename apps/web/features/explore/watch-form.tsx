"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { CreateWatchlistItem, Instrument, TargetDirection, WatchlistItem } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { UNIT_PRICE_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { DecimalInput } from "@/components/ui/money-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StepActions } from "@/components/ui/step-actions";
import { Textarea } from "@/components/ui/textarea";
import { describeApiError, fieldErrorsOf } from "@/lib/api/errors";
import { isFund } from "@/lib/asset-classes";
import { formatDate, formatMoney, signOf, todayInJakarta } from "@/lib/format";
import { useSaveWatch } from "@/lib/queries/watchlist";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { TARGET_DIRECTIONS } from "./labels";

const YIELD_FRACTION_DIGITS = 4;

type Values = { reason: string; direction: TargetDirection; targetPrice: string; targetYield: string; reviewOn: string; note: string };
const API_FIELDS = ["reason", "targetPrice", "targetYield", "reviewOn", "note"] as const;

const isEmptyOrPositive = (value: string) => value === "" || signOf(value) > 0;

/** An overdue date may stay as it is. */
const createSchema = (savedReview: string | null) => z.object({
  reason: z.string().trim().min(3, "Tulis alasanmu, minimal 3 huruf.").max(500, "Paling panjang 500 karakter."),
  direction: z.enum(["below", "above"]),
  targetPrice: z.string().refine(isEmptyOrPositive, "Isi target lebih dari nol, atau kosongkan."),
  targetYield: z.string().refine((value) => isEmptyOrPositive(value) && Number(value) <= 100, "Isi persen lebih dari 0 dan paling banyak 100, atau kosongkan."),
  reviewOn: z.string().refine((date) => date === "" || date === savedReview || date >= todayInJakarta(), "Pilih hari ini atau sesudahnya."),
  note: z.string().trim().max(2_000, "Paling panjang 2.000 karakter."),
});

const canonical = (value: string, digits: number) => formatDecimal(parseDecimal(value, digits), digits);

const toRequest = (instrumentId: string, { reason, direction, targetPrice, targetYield, reviewOn, note }: Values): CreateWatchlistItem => ({
  instrumentId,
  reason,
  note: note || null,
  targetPrice: targetPrice === "" ? null : { direction, unitPrice: canonical(targetPrice, UNIT_PRICE_FRACTION_DIGITS) },
  targetYield: targetYield === "" ? null : canonical(targetYield, YIELD_FRACTION_DIGITS),
  reviewOn: reviewOn || null,
});

/** Writes down why an instrument is followed. Belongs in a dialog, which its title names. */
export function WatchForm({ instrument, item, onSaved }: { instrument: Instrument; item: WatchlistItem | null; onSaved: () => void }) {
  const save = useSaveWatch();
  const keyFor = useIdempotencyKey();
  const { control, register, handleSubmit, setError, formState: { errors, isDirty } } = useForm<Values>({
    defaultValues: {
      reason: item?.reason ?? "",
      direction: item?.targetPrice?.direction ?? "below",
      targetPrice: item?.targetPrice?.unitPrice ?? "",
      targetYield: item?.targetYield ?? "",
      reviewOn: item?.reviewOn ?? "",
      note: item?.note ?? "",
    },
    resolver: zodResolver(createSchema(item?.reviewOn ?? null)),
  });
  const busy = save.isPending;
  const { price } = instrument;
  const fund = isFund(instrument.assetClass);
  const priceName = fund ? "NAB" : "harga";

  function submit(form: Values) {
    if (item !== null && !isDirty) return onSaved();
    const input = toRequest(instrument.id, form);
    save.mutate({ item, input, idempotencyKey: keyFor([item?.id, item?.version, input]) }, {
      onSuccess: onSaved,
      onError: (reason) => { for (const { name, message } of fieldErrorsOf(reason, API_FIELDS)) setError(name, { message }, { shouldFocus: true }); },
    });
  }

  return (
    <form noValidate className="grid gap-6" onSubmit={(event) => void handleSubmit(submit)(event)}>
      <div className="grid gap-2">
        <DialogTitle className="pr-12 wrap-anywhere">{item === null ? "Pantau" : "Ubah pantauan"} {instrument.name}</DialogTitle>
        <DialogDescription>Iuno memberi tahu saat targetnya tercapai, harganya sudah lama tidak diperbarui, atau tanggal tinjaunya tiba. Tidak ada yang dibeli atau dijual otomatis.</DialogDescription>
      </div>

      <Field label="Alasan memantau" hint="Supaya nanti kamu ingat apa yang menarik dari instrumen ini." error={errors.reason?.message}>
        {(props) => <Textarea {...props} rows={2} maxLength={500} readOnly={busy} {...register("reason")} />}
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Controller control={control} name="direction" render={({ field: { value, onChange, onBlur, ref } }) => (
          <Field label="Beri tahu saat" className="sm:content-end">
            {({ id, "aria-describedby": describedBy }) => (
              <Select value={value} onValueChange={onChange} disabled={busy}>
                <SelectTrigger id={id} aria-describedby={describedBy} ref={ref} onBlur={onBlur}><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(TARGET_DIRECTIONS).map(([direction, { change }]) => <SelectItem key={direction} value={direction}>{fund ? "NAB" : "Harga"} {change}</SelectItem>)}</SelectContent>
              </Select>
            )}
          </Field>
        )} />
        <Controller control={control} name="targetPrice" render={({ field }) => (
          <Field optional label={`Target ${priceName}`} error={errors.targetPrice?.message} className="sm:content-end"
            hint={price === null ? `Belum ada ${priceName} yang tercatat.` : `Terakhir ${formatMoney(price.unitPrice, { fractionDigits: UNIT_PRICE_FRACTION_DIGITS })} pada ${formatDate(price.asOf)}.`}>
            {(props) => <DecimalInput {...props} {...field} prefix="Rp" fractionDigits={UNIT_PRICE_FRACTION_DIGITS} readOnly={busy} />}
          </Field>
        )} />
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field optional label="Tanggal tinjau" hint="Kapan kamu ingin melihatnya lagi." error={errors.reviewOn?.message}>
          {(props) => <Input {...props} type="date" min={todayInJakarta()} readOnly={busy} {...register("reviewOn")} />}
        </Field>
        <Controller control={control} name="targetYield" render={({ field }) => (
          <Field optional label="Target imbal hasil (% per tahun)" hint="Sebagai catatan. Iuno belum punya data untuk membandingkannya." error={errors.targetYield?.message}>
            {(props) => <DecimalInput {...props} {...field} fractionDigits={YIELD_FRACTION_DIGITS} readOnly={busy} />}
          </Field>
        )} />
      </div>

      <Field optional label="Catatan" error={errors.note?.message}>
        {(props) => <Textarea {...props} rows={3} maxLength={2_000} readOnly={busy} {...register("note")} />}
      </Field>

      <StepActions pending={busy} error={save.error ? describeApiError(save.error) : null}>
        <DialogClose asChild><Button variant="ghost" disabled={busy}>Batal</Button></DialogClose>
        <OnlineButton type="submit" size="lg" disabled={busy}>{busy ? "Menyimpan…" : item === null ? "Mulai pantau" : "Simpan perubahan"}</OnlineButton>
      </StepActions>
    </form>
  );
}

"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { Instrument } from "@iuno/contracts";
import { factApplies } from "@iuno/domain/instruments";
import { QUANTITY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { useId } from "react";
import { Controller, useForm, useWatch, type Control } from "react-hook-form";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { DecimalInput, MoneyInput } from "@/components/ui/money-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StepActions } from "@/components/ui/step-actions";
import { describeApiError, fieldErrorsOf } from "@/lib/api/errors";
import { INSTRUMENT_CLASS_LABELS } from "@/lib/asset-classes";
import { todayInJakarta } from "@/lib/format";
import { useSaveInstrument } from "@/lib/queries/instruments";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { EMPTY_INSTRUMENT, InstrumentFormSchema, PERCENT_FRACTION_DIGITS, toChangeRequest, toCreateRequest, toFormValues, UNKNOWN, type InstrumentFormValues } from "./instrument-form-values";
import { COUPON_SCHEDULES, INSTRUMENT_STATUSES, LIQUIDITY_ACCESS } from "./labels";

type Name = keyof InstrumentFormValues;
type FieldProps = { name: Name; label: string; hint?: string; optional?: boolean; control: Control<InstrumentFormValues>; readOnly: boolean };

const FIELD_NAMES = Object.keys(EMPTY_INSTRUMENT) as Name[];
const RISK_LEVELS = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((level) => [level, `${level} dari 7${level === 1 ? ", paling rendah" : level === 7 ? ", paling tinggi" : ""}`]));
const LAYOUT = "sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)] sm:gap-8";

function TextField({ name, label, hint, optional = false, control, readOnly, ...input }: FieldProps & Pick<React.ComponentProps<"input">, "type" | "max" | "maxLength" | "inputMode">) {
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => (
      <Field label={label} hint={hint} optional={optional} error={fieldState.error?.message} className={LAYOUT}>
        {(props) => <Input {...props} {...field} autoComplete="off" readOnly={readOnly} {...input} />}
      </Field>
    )} />
  );
}

function NumberField({ name, label, hint, optional = true, control, readOnly, kind }: FieldProps & { kind: "money" | "percent" | "units" }) {
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => (
      <Field label={label} hint={hint} optional={optional} error={fieldState.error?.message} className={LAYOUT}>
        {(props) => kind === "money" ? <MoneyInput {...props} {...field} readOnly={readOnly} />
          : <DecimalInput {...props} {...field} readOnly={readOnly} fractionDigits={kind === "percent" ? PERCENT_FRACTION_DIGITS : QUANTITY_FRACTION_DIGITS} />}
      </Field>
    )} />
  );
}

function SelectField({ name, label, hint, optional = false, control, readOnly, options }: FieldProps & { options: Record<string, string> }) {
  return (
    <Controller control={control} name={name} render={({ field: { value, onChange, onBlur, ref }, fieldState }) => (
      <Field label={label} hint={hint} optional={optional} error={fieldState.error?.message} className={LAYOUT}>
        {({ id, "aria-invalid": invalid, "aria-describedby": describedBy }) => (
          <Select value={value} onValueChange={onChange} disabled={readOnly}>
            <SelectTrigger id={id} aria-invalid={invalid} aria-describedby={describedBy} ref={ref} onBlur={onBlur}><SelectValue /></SelectTrigger>
            <SelectContent>
              {optional && <SelectItem value={UNKNOWN}>Belum diketahui</SelectItem>}
              {Object.entries(options).map(([option, text]) => <SelectItem key={option} value={option}>{text}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </Field>
    )} />
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <fieldset className="m-0 grid min-w-0 gap-5 border-0 border-t border-border p-0 pt-6" aria-describedby={hint ? id : undefined}>
      <legend className="text-section font-strong tracking-title float-left w-full p-0">{title}</legend>
      {hint && <p id={id} className="m-0 -mt-3 text-sm leading-relaxed text-muted-foreground">{hint}</p>}
      {children}
    </fieldset>
  );
}

/** Adds an instrument, or completes what is known about one. Belongs in a dialog, which its title names. */
export function InstrumentForm({ instrument, onSaved }: { instrument: Instrument | null; onSaved: (instrument: Pick<Instrument, "name">) => void }) {
  const save = useSaveInstrument();
  const keyFor = useIdempotencyKey();
  const { control: anyControl, handleSubmit, setError, setFocus } = useForm<InstrumentFormValues>({
    defaultValues: instrument === null ? EMPTY_INSTRUMENT : toFormValues(instrument),
    resolver: zodResolver(InstrumentFormSchema),
  });
  const assetClass = useWatch({ control: anyControl, name: "assetClass" });
  const isBond = factApplies("couponRate", assetClass);
  const isShare = assetClass === "equity";
  const busy = save.isPending;
  const common = { control: anyControl, readOnly: busy };

  function submit(form: InstrumentFormValues) {
    const change = instrument === null ? { create: toCreateRequest(form) } : { instrument, change: toChangeRequest(form, toFormValues(instrument)) };
    if ("change" in change && change.change === null) return onSaved(form);
    save.mutate({ ...change, idempotencyKey: keyFor([instrument?.id, instrument?.version, change]) } as Parameters<typeof save.mutate>[0], {
      onSuccess: onSaved,
      onError: (reason) => {
        const rejected = fieldErrorsOf(reason, FIELD_NAMES);
        for (const { name, message } of rejected) setError(name, { message });
        if (rejected[0]) setFocus(rejected[0].name);
      },
    });
  }

  return (
    <form noValidate className="grid gap-6" onSubmit={(event) => void handleSubmit(submit)(event)}>
      <DialogTitle className="pr-12 wrap-anywhere">{instrument === null ? "Tambah instrumen" : `Data ${instrument.name}`}</DialogTitle>
      <div className="grid gap-5">
        <SelectField {...common} name="assetClass" label="Kelas aset" options={INSTRUMENT_CLASS_LABELS} />
        <TextField {...common} name="name" label="Nama" hint="Seperti tertulis di prospektus atau aplikasi tempat kamu membelinya." maxLength={160} />
        <TextField {...common} name="symbol" label="Kode" hint={isShare ? "Kode saham, misalnya empat huruf di bursa." : "Kalau ada."} optional maxLength={32} />
        <TextField {...common} name="issuerOrManager" label={isShare ? "Perusahaan" : isBond ? "Penerbit" : "Manajer investasi"} maxLength={160} />
        {instrument !== null && <SelectField {...common} name="status" label="Status" options={INSTRUMENT_STATUSES} />}
      </div>

      <Group title="Pembelian" hint="Kosongkan yang belum kamu ketahui. Iuno menampilkannya sebagai belum diketahui, bukan nol. Rekomendasi baru bisa menilai instrumen ini setelah datanya lengkap.">
        <NumberField {...common} name="minimumOrder" kind="money" label="Minimum pembelian" hint={isShare ? "Isi 0 kalau tidak ada batas lain selain kelipatan lembarnya." : "Uang paling sedikit untuk satu pembelian."} />
        <NumberField {...common} name="lotSize" kind="units" label="Kelipatan unit" hint={isShare ? "Saham di bursa dibeli per 100 lembar." : "Unit paling kecil yang bisa dibeli."} />
      </Group>

      <Group title="Biaya" hint="Isi 0 kalau memang tidak ada biaya.">
        <NumberField {...common} name="buyPercent" kind="percent" label="Biaya beli (%)" />
        <NumberField {...common} name="buyFixed" kind="money" label="Biaya beli tetap" hint="Ditambahkan ke setiap pembelian." />
        <NumberField {...common} name="buyMinimum" kind="money" label="Biaya beli paling sedikit" />
        <NumberField {...common} name="sellPercent" kind="percent" label="Biaya jual (%)" hint={isShare ? "Termasuk pajak penjualan." : undefined} />
        <NumberField {...common} name="sellFixed" kind="money" label="Biaya jual tetap" hint="Ditambahkan ke setiap penjualan." />
        <NumberField {...common} name="sellMinimum" kind="money" label="Biaya jual paling sedikit" />
        {!isShare && !isBond && <NumberField {...common} name="annualPercent" kind="percent" label="Biaya pengelolaan per tahun (%)" hint="Sudah dipotong di dalam NAB." />}
      </Group>

      <Group title="Risiko dan waktu">
        <SelectField {...common} name="riskLevel" label="Tingkat risiko" optional options={RISK_LEVELS} />
        <TextField {...common} name="horizonMonthsMinimum" label="Jangka waktu minimum (bulan)" hint="Berapa lama sebaiknya disimpan." optional inputMode="numeric" />
        <SelectField {...common} name="access" label="Bisa dijual" optional options={LIQUIDITY_ACCESS} />
        <TextField {...common} name="settlementDays" label="Uang diterima setelah (hari kerja)" optional inputMode="numeric" />
        <TextField {...common} name="lockUpMonths" label="Tidak bisa dijual selama (bulan)" hint="Kosongkan kalau tidak ada masa tunggu." optional inputMode="numeric" />
        <TextField {...common} name="liquidityNotes" label="Catatan likuiditas" optional maxLength={300} />
      </Group>

      <Group title={isBond ? "Obligasi" : "Pembanding"}>
        {isBond && <>
          <NumberField {...common} name="couponRate" kind="percent" label="Kupon per tahun (%)" />
          <SelectField {...common} name="couponsPerYear" label="Kupon dibayar" optional options={COUPON_SCHEDULES} />
          <NumberField {...common} name="faceValue" kind="money" label="Pokok per unit" hint="Uang yang kembali saat jatuh tempo untuk satu unit. Pakai satuan yang sama dengan harganya." />
          <TextField {...common} name="maturityDate" type="date" label="Jatuh tempo" optional />
          <TextField {...common} name="rating" label="Rating" hint="Misalnya idAA, dari lembaga pemeringkat." optional maxLength={32} />
        </>}
        <TextField {...common} name="category" label={isShare ? "Sektor" : "Kategori"} optional maxLength={120} />
        <TextField {...common} name="benchmark" label="Tolok ukur" hint="Indeks atau suku bunga pembandingnya." optional maxLength={120} />
      </Group>

      <Group title="Sumber data" hint="Wajib kalau ada data di atas yang diisi, supaya kamu tahu kapan harus memeriksanya lagi.">
        <TextField {...common} name="metadataSource" label="Sumber" hint="Misalnya prospektus atau alamat webnya." optional maxLength={300} />
        <TextField {...common} name="metadataVerifiedOn" type="date" max={todayInJakarta()} label="Diperiksa tanggal" optional />
      </Group>

      <StepActions pending={busy} error={save.error ? describeApiError(save.error) : null}>
        <DialogClose asChild><Button variant="ghost" disabled={busy}>Batal</Button></DialogClose>
        <OnlineButton type="submit" size="lg" disabled={busy}>{busy ? "Menyimpan…" : "Simpan instrumen"}</OnlineButton>
      </StepActions>
    </form>
  );
}

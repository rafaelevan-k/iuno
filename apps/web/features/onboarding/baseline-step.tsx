"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { FinancialBaselineFormSchema, type CreateFinancialBaseline, type FinancialBaseline, type FinancialBaselineForm } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { budgetExceedsSurplus, DEFAULT_EMERGENCY_FUND_MONTHS, defaultEmergencyFundTarget, emergencyFundCoverageTenths, monthlySurplus } from "@iuno/domain/profile";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Controller, useForm, useWatch, type Control, type Resolver } from "react-hook-form";
import { Money, Quantity } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Skeleton } from "@/components/ui/skeleton";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError, fieldErrorsOf } from "@/lib/api/errors";
import { HOME } from "@/lib/auth/redirect";
import { formatDate, fromJakartaInput, toJakartaInput } from "@/lib/format";
import { useFinancialBaseline, useSaveFinancialBaseline } from "@/lib/queries/financial-baseline";
import { StepActions } from "./step-actions";

type AmountName = Exclude<keyof FinancialBaselineForm, "effectiveFrom">;
type FormOutput = ReturnType<typeof FinancialBaselineFormSchema.parse>;
type AmountField = { name: AmountName; label: string; hint: string; optional?: boolean };

const SECTIONS: { title: string; fields: AmountField[] }[] = [
  {
    title: "Arus kas bulanan",
    fields: [
      { name: "monthlyIncome", label: "Pemasukan per bulan", hint: "Uang yang rutin kamu terima setelah pajak, termasuk kiriman keluarga. Kalau tidak tetap, pakai bulan yang paling kecil." },
      { name: "monthlyExpenses", label: "Pengeluaran per bulan", hint: "Semua kebutuhan rutin, termasuk sewa, tagihan, dan cicilan." },
    ],
  },
  {
    title: "Utang dan dana darurat",
    fields: [
      { name: "totalDebt", label: "Total utang", hint: "Sisa semua utang yang belum lunas, misalnya paylater, kartu kredit, atau pinjaman." },
      { name: "emergencyFundCurrent", label: "Dana darurat saat ini", hint: "Uang untuk keadaan mendesak yang bisa diambil kapan saja, misalnya di tabungan. Jangan hitung investasi yang nilainya bisa turun." },
      { name: "emergencyFundTarget", label: "Target dana darurat", hint: `Jumlah dana darurat yang ingin kamu miliki. Kosongkan untuk memakai ${DEFAULT_EMERGENCY_FUND_MONTHS} kali pengeluaran per bulan.`, optional: true },
    ],
  },
  {
    title: "Rencana investasi",
    fields: [
      { name: "investableBudget", label: "Budget investasi per bulan", hint: "Uang yang siap kamu investasikan setiap bulan setelah semua kebutuhan terpenuhi." },
      { name: "liquidityNeed", label: "Kebutuhan likuiditas", hint: "Uang yang akan terpakai dalam waktu dekat di luar dana darurat, misalnya biaya kuliah semester depan. Kosongkan kalau tidak ada.", optional: true },
    ],
  },
];
const AMOUNTS = SECTIONS.flatMap(({ fields }) => fields.map(({ name }) => name));
const FIELDS = [...AMOUNTS, "effectiveFrom"] as const;

const EMPTY: FinancialBaselineForm = { monthlyIncome: "", monthlyExpenses: "", totalDebt: "", emergencyFundCurrent: "", emergencyFundTarget: "", investableBudget: "", liquidityNeed: "", effectiveFrom: "" };

const toMinor = (value: string) => parseDecimal(value, MONEY_FRACTION_DIGITS);
const fromMinor = (value: bigint) => formatDecimal(value, MONEY_FRACTION_DIGITS);

/** The date stays empty: it belongs to the version that is on record, not to the next one. */
const toForm = (saved: FinancialBaseline | null): FinancialBaselineForm => saved === null ? EMPTY : {
  ...EMPTY,
  ...Object.fromEntries(AMOUNTS.map((name) => [name, saved[name]])),
  ...(saved.emergencyFundTargetIsDefault ? { emergencyFundTarget: "" } : {}),
};

const today = () => toJakartaInput(new Date()).slice(0, 10);

function toRequest({ effectiveFrom, ...amounts }: FormOutput): CreateFinancialBaseline {
  const canonical = Object.fromEntries(Object.entries(amounts).flatMap(([name, value]) => value === undefined ? [] : [[name, fromMinor(toMinor(value))]]));
  return {
    ...canonical as Omit<CreateFinancialBaseline, "currency" | "liquidityNeed">,
    currency: "IDR",
    liquidityNeed: canonical.liquidityNeed ?? "0",
    // Midnight today can be before the version that was saved this morning, so let the API use the time it is now.
    ...(effectiveFrom === undefined || effectiveFrom === today() ? {} : { effectiveFrom: fromJakartaInput(`${effectiveFrom}T00:00`) }),
  };
}

const isOnRecord = (input: CreateFinancialBaseline, saved: FinancialBaseline | null) =>
  saved !== null
  && input.effectiveFrom === undefined
  && (input.emergencyFundTarget === undefined) === saved.emergencyFundTargetIsDefault
  && AMOUNTS.every((name) => input[name] === undefined || input[name] === saved[name]);

const validate = zodResolver(FinancialBaselineFormSchema);
const resolver: Resolver<FinancialBaselineForm, unknown, FormOutput> = async (values, context, options) => {
  // The browser reports a half-typed date as empty, which would mean today.
  const { validity } = (options.fields.effectiveFrom?.ref ?? {}) as Partial<HTMLInputElement>;
  const result = await validate({ ...values, effectiveFrom: validity?.badInput ? "incomplete" : values.effectiveFrom }, context, options);
  if (result.errors.effectiveFrom) result.errors.effectiveFrom.message = "Lengkapi tanggalnya, atau kosongkan.";
  return result;
};

type BaselineStepProps = {
  /** What was typed before the user looked at another step. */
  draft: FinancialBaselineForm | undefined;
  onLeave: (draft: FinancialBaselineForm | undefined) => void;
  pending: boolean;
  error: string | null;
  onBack: (() => void) | undefined;
  /** The baseline is on record; continue with the next step. */
  onSaved: () => void;
};

export function BaselineStep(props: BaselineStepProps) {
  const { data, error, isFetching, refetch } = useFinancialBaseline();
  if (data === undefined) {
    return error
      ? <ErrorState title="Kondisi keuangan belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />
      : <div role="status" aria-busy="true" className="grid gap-4"><span className="sr-only">Memuat kondisi keuangan…</span><Skeleton className="h-64 rounded-xl" /><Skeleton className="h-80 rounded-xl" /></div>;
  }
  return <BaselineFields {...props} current={data} onReload={async () => (await refetch()).data} />;
}

function BaselineFields({ draft, onLeave, pending, error, onBack, onSaved, current, onReload }: BaselineStepProps & { current: FinancialBaseline | null; onReload: () => Promise<FinancialBaseline | null | undefined> }) {
  const save = useSaveFinancialBaseline();
  // The version that this form started from. A newer one from elsewhere must not be replaced unnoticed.
  const [basis, setBasis] = useState(current);
  const { control, register, handleSubmit, getValues, setError, reset, formState: { errors } } = useForm<FinancialBaselineForm, unknown, FormOutput>({ defaultValues: draft ?? toForm(current), resolver });
  const sent = useRef({ change: "", idempotencyKey: "" });

  useEffect(() => () => {
    const typed = getValues();
    const saved = toForm(basis);
    onLeave(FIELDS.some((name) => typed[name] !== saved[name]) ? typed : undefined);
  }, [basis, getValues, onLeave]);

  function submit(form: FormOutput) {
    const input = toRequest(form);
    if (isOnRecord(input, basis)) return onSaved();

    const version = basis?.version ?? 0;
    // The same change keeps its key, so sending it again after a lost answer does not add a second version.
    const change = JSON.stringify([version, input]);
    if (sent.current.change !== change) sent.current = { change, idempotencyKey: crypto.randomUUID() };
    save.mutate({ input, version, idempotencyKey: sent.current.idempotencyKey }, {
      onSuccess: (saved) => {
        setBasis(saved);
        reset(toForm(saved));
        onSaved();
      },
      onError: (failure) => {
        fieldErrorsOf(failure, FIELDS).forEach(({ name, message }, index) => setError(name, { message }, { shouldFocus: index === 0 }));
        if (isOutdated(failure)) void onReload().then((latest) => { if (latest !== undefined) setBasis(latest); });
      },
    });
  }

  // Read-only instead of disabled: a disabled field cannot take the focus when the API rejects it.
  const busy = pending || save.isPending;
  return (
    <form noValidate className="grid gap-6" onSubmit={(event) => void handleSubmit(submit)(event)}>
      <p className="m-0 text-sm leading-relaxed text-muted-foreground">Semua nominal dalam Rupiah. Perkiraan sudah cukup, dan kamu bisa mengubahnya nanti. Isi 0 kalau memang tidak ada.</p>
      {SECTIONS.map(({ title, fields }, index) => (
        <fieldset key={title} className="m-0 grid min-w-0 gap-6 rounded-xl border border-border bg-panel p-5 sm:p-6">
          <legend className="float-left w-full p-0 font-display text-2xl tracking-title">{title}</legend>
          {fields.map(({ name, ...field }) => (
            <Controller
              key={name}
              control={control}
              name={name}
              render={({ field: input, fieldState }) => (
                <Field {...field} error={fieldState.error?.message} className={FIELD_LAYOUT}>
                  {(props) => <MoneyInput {...props} {...input} readOnly={busy} />}
                </Field>
              )}
            />
          ))}
          {index === SECTIONS.length - 1 && (
            <Field
              label="Berlaku sejak"
              optional
              hint={`Kosongkan kalau berlaku mulai hari ini.${basis ? ` Data yang tersimpan berlaku sejak ${formatDate(basis.effectiveFrom)}; tanggal baru harus setelahnya.` : " Pilih tanggal yang sudah lewat kalau angka ini berlaku sejak saat itu."}`}
              error={errors.effectiveFrom?.message}
              className={FIELD_LAYOUT}
            >
              {(props) => <Input {...props} type="date" max={today()} readOnly={busy} {...register("effectiveFrom")} />}
            </Field>
          )}
        </fieldset>
      ))}
      <Summary control={control} />
      <StepActions pending={busy} error={save.error ? describeSaveError(save.error) : error} onBack={onBack}>
        <Button asChild variant="ghost"><Link href={HOME}>Lanjut nanti</Link></Button>
        <Button type="submit" size="lg" disabled={busy}>{busy ? "Menyimpan…" : "Simpan dan lanjutkan"}</Button>
      </StepActions>
    </form>
  );
}

const FIELD_LAYOUT = "sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)] sm:gap-8";

const isOutdated = (error: unknown) => error instanceof IunoApiError && error.code === "PRECONDITION_FAILED";
const describeSaveError = (error: unknown) => isOutdated(error)
  ? "Kondisi keuanganmu sudah diubah dari tempat lain, jadi isian ini belum disimpan. Periksa lagi, lalu simpan kalau isian ini yang benar."
  : describeApiError(error);

/** What the amounts mean together, while they are being typed. */
function Summary({ control }: { control: Control<FinancialBaselineForm, unknown, FormOutput> }) {
  const values = useWatch({ control });
  const read = (name: AmountName) => values[name] ? toMinor(values[name]) : null;
  const monthlyIncomeMinor = read("monthlyIncome");
  const monthlyExpensesMinor = read("monthlyExpenses");
  const investableBudgetMinor = read("investableBudget");
  const fund = read("emergencyFundCurrent");
  const target = read("emergencyFundTarget");

  const cashFlow = monthlyIncomeMinor === null || monthlyExpensesMinor === null ? null : { monthlyIncomeMinor, monthlyExpensesMinor };
  const coverage = fund === null || monthlyExpensesMinor === null ? null : emergencyFundCoverageTenths(fund, monthlyExpensesMinor);
  const defaultTarget = target === null && monthlyExpensesMinor !== null ? defaultEmergencyFundTarget(monthlyExpensesMinor) : null;
  const shownTarget = target ?? defaultTarget;
  const exceeds = cashFlow !== null && investableBudgetMinor !== null && budgetExceedsSurplus({ ...cashFlow, investableBudgetMinor });

  return (
    <section aria-labelledby="baseline-summary" className="grid gap-5 rounded-xl border border-border p-5 sm:p-6">
      <h2 id="baseline-summary" className="m-0 font-display text-2xl font-normal tracking-title">Ringkasan</h2>
      <dl className="m-0 grid gap-5 sm:grid-cols-3">
        <Figure term="Sisa kas per bulan" note="Pemasukan dikurangi pengeluaran">
          <Money value={cashFlow && fromMinor(monthlySurplus(cashFlow))} />
        </Figure>
        <Figure term="Dana darurat cukup untuk" note={monthlyExpensesMinor !== null && fund !== null && coverage === null ? "Tidak bisa dihitung tanpa pengeluaran" : "Dengan pengeluaran saat ini"}>
          <Quantity unit="bulan" value={coverage === null ? null : formatDecimal(coverage, 1)} />
        </Figure>
        <Figure term="Target dana darurat" note={target === null ? `${DEFAULT_EMERGENCY_FUND_MONTHS} kali pengeluaran per bulan` : "Target yang kamu isi"}>
          <Money value={shownTarget === null ? null : fromMinor(shownTarget)} />
        </Figure>
      </dl>
      {/* Always there, so a screen reader notices when the warning appears. */}
      <div role="status">
        {exceeds && (
          <p className="m-0 flex items-start gap-3 rounded-md border border-warning/30 bg-warning/5 px-4 py-3 text-sm leading-relaxed">
            <Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warning" />
            Budget investasi melebihi sisa kas bulananmu. Kamu tetap bisa menyimpannya, tetapi sebaiknya periksa lagi.
          </p>
        )}
      </div>
    </section>
  );
}

function Figure({ term, note, children }: { term: string; note: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-1">
      <dt className="text-xs text-muted-foreground">{term}</dt>
      <dd className="m-0 text-lg font-strong wrap-anywhere">{children}</dd>
      <dd className="m-0 text-xs text-muted-foreground">{note}</dd>
    </div>
  );
}

"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { FinancialBaseline, Goal, Instrument, InvestableAssetClass, RecommendationJob, RiskAssessment } from "@iuno/contracts";
import Link from "next/link";
import { useId, useMemo, useRef, useState } from "react";
import { Controller, useForm, useWatch, type Resolver } from "react-hook-form";
import { OnlineButton } from "@/components/online-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StepActions } from "@/components/ui/step-actions";
import { FINANCES_PAGE, withReturn } from "@/features/settings/profile-page";
import { describeApiError, fieldErrorsOf } from "@/lib/api/errors";
import { INSTRUMENT_CLASS_LABELS } from "@/lib/asset-classes";
import { formatDate, formatMoney } from "@/lib/format";
import { useRequestRecommendation } from "@/lib/queries/recommendations";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { cn } from "@/lib/utils";
import { InstrumentChoice } from "./instrument-choice";
import { InvestableCash } from "./investable-cash";
import { MissingProfile, type MissingPart } from "./missing-profile";
import type { RequestStart } from "./request-address";
import { ALL_GOALS, ASSET_CLASSES, createRequestSchema, isUsable, MAX_EXCLUDED, MAX_INSTRUMENTS, plannedMonths, PROFILE_LIMIT, startValues, toRequest, type Horizon, type RequestValues } from "./request-values";

const API_FIELDS = ["goalId", "amount", "confirmedFreeCash", "horizonMonths", "assetClasses"] as const;

type RequestFormProps = {
  start: RequestStart;
  goals: readonly Goal[];
  baseline: FinancialBaseline;
  assessment: RiskAssessment;
  /** The active ones; undefined while the catalog cannot be loaded. */
  instruments: readonly Instrument[] | undefined;
  /** What went missing while the form was open. */
  missing: readonly MissingPart[];
  /** This page, with what the link filled in. */
  address: string;
  onAccepted: (job: RecommendationJob) => void;
};

export function RequestForm({ start, goals: allGoals, baseline, assessment, instruments, missing, address, onAccepted }: RequestFormProps) {
  const id = useId();
  const request = useRequestRecommendation();
  const keyFor = useIdempotencyKey();
  const goals = useMemo(() => allGoals.filter(isUsable), [allGoals]);
  const { answers, maxInstrumentRiskLevel } = assessment;
  const horizonOf = (goalId: string): Horizon => {
    const goal = goals.find((item) => item.id === goalId);
    return { planned: plannedMonths(goal, answers), isFromGoal: goal !== undefined };
  };
  const [notices] = useState(() => describeDropped(start, allGoals, instruments));

  const resolver: Resolver<RequestValues> = (values, context, options) => zodResolver(createRequestSchema(horizonOf(values.goalId)))(values, context, options);
  const { control, register, handleSubmit, getValues, setValue, setError, clearErrors, formState: { errors } } = useForm<RequestValues>({
    defaultValues: startValues(start, { goals, baseline, answers, instrumentIds: known(start.instrumentIds, instruments) }),
    resolver,
  });
  const [goalId, amount, confirmedFreeCash, committedPurchases, assetClasses, instrumentIds, excludedInstrumentIds] = useWatch({ control, name: ["goalId", "amount", "confirmedFreeCash", "committedPurchases", "assetClasses", "instrumentIds", "excludedInstrumentIds"] });
  const goal = goals.find((item) => item.id === goalId);
  const firstClass = useRef<HTMLButtonElement>(null);
  const isWholeCatalog = instrumentIds.length === 0;

  function chooseGoal(next: string) {
    const { horizonMonths } = getValues();
    const [before, after] = [horizonOf(getValues("goalId")), horizonOf(next)];
    setValue("goalId", next);
    clearErrors(["goalId", "horizonMonths"]);
    // The horizon follows the goal until the user chooses one.
    if (horizonMonths === "" || horizonMonths === String(before.planned)) setValue("horizonMonths", String(after.planned));
  }

  function submit(values: RequestValues) {
    const input = toRequest(values, horizonOf(values.goalId));
    request.mutate({ input, idempotencyKey: keyFor(input) }, {
      onSuccess: onAccepted,
      onError: (failure) => fieldErrorsOf(failure, API_FIELDS).forEach(({ name, message }, index) => setError(name, { message }, { shouldFocus: index === 0 })),
    });
  }

  // Read-only instead of disabled: a disabled field cannot take the focus when the API rejects it. Stays so while the next page opens.
  const busy = request.isPending || request.isSuccess;
  return (
    <form noValidate className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-14 gap-y-12 xl:grid-cols-[minmax(0,1fr)_360px]" onSubmit={(event) => void handleSubmit(submit)(event)}>
      <CatalogNotice instruments={instruments} />
      {notices.length > 0 && <ul className="col-span-full m-0 grid list-none gap-1 rounded-md bg-warning/10 px-4 py-3 text-sm leading-relaxed">{notices.map((notice) => <li key={notice}>{notice}</li>)}</ul>}

      <fieldset className={PANEL}>
        <legend className={LEGEND}>Uang dan tujuannya</legend>
        <Controller
          control={control}
          name="goalId"
          render={({ field: { value, onBlur, ref } }) => (
            <Field label="Tujuan" hint="Uang ini untuk apa. Target alokasi dan jangka waktunya ikut dipakai." error={errors.goalId?.message} className={FIELD_LAYOUT}>
              {({ id: triggerId, "aria-invalid": invalid, "aria-describedby": describedBy }) => (
                <Select value={value} onValueChange={chooseGoal} disabled={busy}>
                  <SelectTrigger id={triggerId} aria-invalid={invalid} aria-describedby={describedBy} ref={ref} onBlur={onBlur}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_GOALS}>Semua tujuan aktif</SelectItem>
                    {goals.map(({ id: value, name }) => <SelectItem key={value} value={value}>{name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            </Field>
          )}
        />
        <Controller
          control={control}
          name="amount"
          render={({ field }) => (
            <Field label="Nominal" hint={`Yang ingin kamu investasikan sekarang. Budget bulananmu ${formatMoney(baseline.investableBudget)}.`} error={errors.amount?.message} className={FIELD_LAYOUT}>
              {(props) => <MoneyInput {...props} {...field} readOnly={busy} />}
            </Field>
          )}
        />
        <Controller
          control={control}
          name="confirmedFreeCash"
          render={({ field }) => (
            <Field label="Kas bebas" hint="Uang tunai dan tabunganmu di luar dana darurat. Kebutuhan likuiditas dari kondisi keuanganmu dikurangi otomatis. Periksa saldonya dulu; Iuno tidak bisa melihatnya." error={errors.confirmedFreeCash?.message} className={FIELD_LAYOUT}>
              {(props) => <MoneyInput {...props} {...field} readOnly={busy} />}
            </Field>
          )}
        />
        <Controller
          control={control}
          name="committedPurchases"
          render={({ field }) => (
            <Field optional label="Pembelian lain" hint="Bagian dari uang ini yang sudah kamu janjikan untuk pembelian lain, misalnya pesanan yang belum selesai." error={errors.committedPurchases?.message} className={FIELD_LAYOUT}>
              {(props) => <MoneyInput {...props} {...field} readOnly={busy} />}
            </Field>
          )}
        />
        <Field
          label="Jangka waktu dalam bulan"
          hint={goal ? `Terisi sampai ${formatDate(goal.targetDate)}, tanggal target ${goal.name}. Perkecil kalau uangnya bisa terpakai lebih awal.` : "Terisi dari jawabanmu di kuesioner risiko. Ubah kalau uang ini terpakai lebih awal atau lebih lama."}
          error={errors.horizonMonths?.message}
          className={FIELD_LAYOUT}
        >
          {(props) => <Input {...props} inputMode="numeric" autoComplete="off" maxLength={3} className="tabular-nums" readOnly={busy} {...register("horizonMonths")} />}
        </Field>
      </fieldset>

      <InvestableCash amounts={{ amount, confirmedFreeCash, committedPurchases }} baseline={baseline} financesPage={withReturn(FINANCES_PAGE, address)} className="xl:sticky xl:top-8 xl:row-span-2" />

      <div className="grid gap-12">
        <fieldset className={PANEL}>
          <legend className={LEGEND}>Yang dinilai</legend>
          <InstrumentChoice
            label="Hanya instrumen tertentu"
            hint="Kosongkan untuk menilai semua instrumen aktif di katalog. Yang dipilih tetap harus lolos semua batasmu."
            instruments={instruments}
            unavailable={excludedInstrumentIds}
            selected={instrumentIds}
            max={MAX_INSTRUMENTS}
            disabled={busy}
            onChange={(ids) => setValue("instrumentIds", ids)}
          />
          {isWholeCatalog && (
            <Controller
              control={control}
              name="assetClasses"
              render={({ field: { onChange, ref } }) => (
                <AssetClassChoice id={id} selected={assetClasses} error={errors.assetClasses?.message} disabled={busy} onChange={onChange} firstRef={(element) => { firstClass.current = element; ref(element); }} />
              )}
            />
          )}
        </fieldset>
        <fieldset className={PANEL}>
          <legend className={LEGEND}>Batasan tambahan</legend>
          <Controller
            control={control}
            name="maxRiskLevel"
            render={({ field: { value, onChange, onBlur, ref } }) => (
              <Field label="Tingkat risiko paling tinggi" hint="Hanya bisa lebih rendah dari batas profil risikomu." className={FIELD_LAYOUT}>
                {({ id: triggerId, "aria-describedby": describedBy }) => (
                  <Select value={value} onValueChange={onChange} disabled={busy}>
                    <SelectTrigger id={triggerId} aria-describedby={describedBy} ref={ref} onBlur={onBlur}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={PROFILE_LIMIT}>Sesuai profil, {maxInstrumentRiskLevel} dari 7</SelectItem>
                      {Array.from({ length: maxInstrumentRiskLevel - 1 }, (_, index) => String(maxInstrumentRiskLevel - 1 - index)).map((level) => <SelectItem key={level} value={level}>{level} dari 7</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
              </Field>
            )}
          />
          {isWholeCatalog && (
            <InstrumentChoice
              label="Jangan nilai instrumen ini"
              hint="Hanya untuk permintaan ini, di luar daftar larangan di pengaturanmu."
              instruments={instruments}
              unavailable={[]}
              selected={excludedInstrumentIds}
              max={MAX_EXCLUDED}
              disabled={busy}
              onChange={(ids) => setValue("excludedInstrumentIds", ids)}
            />
          )}
        </fieldset>
        {missing.length > 0 && <MissingProfile parts={missing} back={address} />}
        <StepActions pending={busy} error={request.error && fieldErrorsOf(request.error, API_FIELDS).length === 0 ? describeApiError(request.error) : null}>
          <OnlineButton type="submit" size="lg" disabled={busy || missing.length > 0}>{busy ? "Mengirim…" : "Minta rekomendasi"}</OnlineButton>
        </StepActions>
        <p className="m-0 text-xs leading-relaxed text-muted-foreground">Hasilnya bisa berupa saran untuk tidak membeli. Iuno tidak pernah bertransaksi untukmu, dan keputusannya tetap milikmu.</p>
      </div>
    </form>
  );
}

function AssetClassChoice({ id, selected, error, disabled, onChange, firstRef }: { id: string; selected: readonly InvestableAssetClass[]; error: string | undefined; disabled: boolean; onChange: (selected: InvestableAssetClass[]) => void; firstRef: React.Ref<HTMLButtonElement> }) {
  return (
    <div role="group" aria-labelledby={`${id}-classes`} aria-describedby={error ? `${id}-classes-error` : undefined} className="grid gap-3">
      <p id={`${id}-classes`} className="m-0 text-sm font-strong">Kelas aset</p>
      <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {ASSET_CLASSES.map((assetClass, index) => (
          <label key={assetClass} className="flex min-h-touch cursor-pointer items-center gap-3 text-sm">
            <Checkbox
              ref={index === 0 ? firstRef : undefined}
              aria-invalid={error !== undefined}
              disabled={disabled}
              checked={selected.includes(assetClass)}
              onCheckedChange={(checked) => onChange(ASSET_CLASSES.filter((other) => other === assetClass ? checked === true : selected.includes(other)))}
            />
            {INSTRUMENT_CLASS_LABELS[assetClass]}
          </label>
        ))}
      </div>
      {error && <p id={`${id}-classes-error`} className="m-0 text-sm text-negative">{error}</p>}
    </div>
  );
}

const canBeJudged = ({ metadata, price }: Instrument) => metadata.status === "complete" && price !== null && price.quality !== "stale";

/** Says before the form is filled in what would otherwise only be said after the analysis. */
function CatalogNotice({ instruments }: { instruments: readonly Instrument[] | undefined }) {
  if (instruments === undefined || instruments.some(canBeJudged)) return null;
  return (
    <p className="col-span-full m-0 rounded-md bg-warning/10 px-4 py-3 text-sm leading-relaxed">
      {instruments.length === 0
        ? "Katalogmu masih kosong, jadi belum ada yang bisa dinilai. Tambahkan dulu instrumen yang ingin kamu pertimbangkan, lalu catat harganya."
        : "Belum ada instrumen yang datanya lengkap dan harganya masih baru, jadi belum ada yang bisa dinilai. Lengkapi dulu yang ingin kamu pertimbangkan."}{" "}
      <Link href="/explore" className="text-iuno-blue-soft underline underline-offset-4">Buka katalog</Link>
    </p>
  );
}

const known = (ids: readonly string[] = [], instruments: readonly Instrument[] = []) => ids.filter((id) => instruments.some((instrument) => instrument.id === id)).slice(0, MAX_INSTRUMENTS);

/** What the link asked for that cannot be used, so nothing disappears silently. */
function describeDropped({ goalId, instrumentIds = [] }: RequestStart, goals: readonly Goal[], instruments: readonly Instrument[] | undefined): string[] {
  const goal = goals.find(({ id }) => id === goalId);
  const dropped = instrumentIds.length - known(instrumentIds, instruments).length;
  return [
    ...(goalId === undefined || (goal && isUsable(goal)) ? [] : [goal ? `Tujuan “${goal.name}” sedang tidak aktif atau tanggalnya sudah lewat, jadi tidak bisa dipilih.` : "Tujuan dari tautan ini tidak ditemukan."]),
    ...(dropped === 0 ? [] : [`${dropped} instrumen dari tautan ini tidak bisa dipilih, karena tidak aktif, tidak ditemukan, atau melebihi batas ${MAX_INSTRUMENTS}.`]),
  ];
}

const PANEL = "m-0 grid min-w-0 gap-6 border-0 p-0";
const LEGEND = cn("text-section font-strong tracking-title float-left w-full p-0");
const FIELD_LAYOUT = "sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)] sm:gap-8";

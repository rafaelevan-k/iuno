"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AssetClassSchema, GoalFormSchema, type AssetClass, type CreateGoal, type Goal, type GoalForm as GoalValues } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { addMonths, MAX_PROJECTION_MONTHS, suggestTargetAllocation, wholeMonthsUntil } from "@iuno/domain/goals";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Controller, useForm, useWatch, type FieldErrors } from "react-hook-form";
import { Figure } from "@/components/data/figure";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StepActions } from "@/components/ui/step-actions";
import { describeApiError, fieldErrorsOf, isOutdated } from "@/lib/api/errors";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { formatDate, formatMoney, formatPercent, todayInJakarta } from "@/lib/format";
import { useSaveGoal } from "@/lib/queries/goals";
import { useRiskAssessment } from "@/lib/queries/risk-profile";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { cn } from "@/lib/utils";
import { PRIORITIES, STATUS_LABELS } from "./labels";

type FormOutput = ReturnType<typeof GoalFormSchema.parse>;
type Shares = GoalValues["targetAllocation"];

/** What was typed, and whether the allocation still changes along with the other fields. */
export type GoalDraft = { values: GoalValues; followsSuggestion: boolean };

const FIELDS = ["name", "targetAmount", "targetDate", "priority", "liquidityNeed", "targetAllocation"] as const;
const LOWEST_PRIORITY = 5;
const PERCENT_FRACTION_DIGITS = 2;
const ASSET_CLASSES = AssetClassSchema.options;
const NO_SHARES = Object.fromEntries(ASSET_CLASSES.map((assetClass) => [assetClass, ""])) as Shares;

const toMinor = (value: string) => parseDecimal(value, MONEY_FRACTION_DIGITS);
const canonicalMoney = (value: string) => formatDecimal(toMinor(value), MONEY_FRACTION_DIGITS);
const canonicalPercent = (value: string) => formatDecimal(parseDecimal(value, PERCENT_FRACTION_DIGITS), PERCENT_FRACTION_DIGITS);

const toShares = (allocation: Partial<Record<AssetClass, string | number>>): Shares => ({
  ...NO_SHARES,
  ...Object.fromEntries(Object.entries(allocation).map(([assetClass, share]) => [assetClass, String(share).replace(".", ",")])),
});

const toForm = (goal: Goal): GoalValues => ({
  name: goal.name,
  targetAmount: goal.targetAmount,
  targetDate: goal.targetDate,
  priority: goal.priority,
  liquidityNeed: goal.liquidityNeed === "0" ? "" : goal.liquidityNeed,
  targetAllocation: toShares(goal.targetAllocation),
});

const toRequest = ({ targetAmount, liquidityNeed, targetAllocation, ...form }: FormOutput): CreateGoal => ({
  ...form,
  targetAmount: canonicalMoney(targetAmount),
  liquidityNeed: canonicalMoney(liquidityNeed ?? "0"),
  targetAllocation: Object.fromEntries(Object.entries(targetAllocation).map(([assetClass, share]) => [assetClass, canonicalPercent(share)]).filter(([, share]) => share !== "0")),
});

const isOnRecord = (input: CreateGoal, goal: Goal | null) =>
  goal !== null
  && (["name", "targetAmount", "targetDate", "priority", "liquidityNeed"] as const).every((name) => input[name] === goal[name])
  && ASSET_CLASSES.every((assetClass) => input.targetAllocation[assetClass] === goal.targetAllocation[assetClass]);

/** `null` until there is a date in the future and a risk limit. */
function suggest({ targetDate, targetAmount, liquidityNeed }: Pick<GoalValues, "targetDate" | "targetAmount" | "liquidityNeed">, maxInstrumentRiskLevel: number | undefined) {
  const today = todayInJakarta();
  if (maxInstrumentRiskLevel === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate) || targetDate <= today) return null;
  const targetMinor = toMinor(targetAmount || "0");
  const monthsRemaining = wholeMonthsUntil(today, targetDate);
  const shares = toShares(suggestTargetAllocation({
    monthsRemaining,
    maxInstrumentRiskLevel,
    liquidity: targetMinor > BigInt(0) ? { needMinor: toMinor(liquidityNeed || "0"), targetMinor } : undefined,
  }));
  return { monthsRemaining, maxInstrumentRiskLevel, shares };
}

/** `null` while one of the shares is not a percentage. */
function totalOf(shares: Shares): string | null {
  let total = BigInt(0);
  for (const share of Object.values(shares)) {
    const text = share.trim().replace(",", ".") || "0";
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) return null;
    total += parseDecimal(text, PERCENT_FRACTION_DIGITS);
  }
  return formatDecimal(total, PERCENT_FRACTION_DIGITS);
}

type Change = { term: string; value: string };

/** What the latest version says where it differs from the one this form started from. */
function changesIn(latest: Goal, before: Goal): Change[] {
  const describe = (goal: Goal): Change[] => [
    { term: "Nama tujuan", value: goal.name },
    { term: "Target", value: formatMoney(goal.targetAmount) ?? "" },
    { term: "Tanggal target", value: formatDate(goal.targetDate) ?? "" },
    { term: "Prioritas", value: PRIORITIES[goal.priority] ?? "" },
    { term: "Kebutuhan likuiditas", value: formatMoney(goal.liquidityNeed) ?? "" },
    { term: "Target alokasi", value: ASSET_CLASSES.flatMap((assetClass) => goal.targetAllocation[assetClass] === undefined ? [] : `${ASSET_CLASS_LABELS[assetClass]} ${formatPercent(goal.targetAllocation[assetClass])}`).join(", ") },
    { term: "Status", value: STATUS_LABELS[goal.status] },
  ];
  const old = describe(before);
  return describe(latest).filter(({ value }, index) => value !== old[index]?.value);
}

const validate = zodResolver(GoalFormSchema);

type GoalFormProps = {
  /** The goal to change, or `null` for a new one. */
  goal: Goal | null;
  /** What was typed before this left the screen. */
  draft?: GoalDraft | undefined;
  /** For a new goal. */
  defaultPriority: number;
  pending?: boolean;
  error?: string | null;
  /** Called with the version that the form started from, so the draft can continue from it. */
  onLeave?: (goal: Goal | null, draft: GoalDraft) => void;
  onSaved: () => void;
  /** The latest version of a goal; `null` when it is gone, `undefined` when that is unknown. */
  onReload: (id: string) => Promise<Goal | null | undefined>;
  onBack?: (() => void) | undefined;
  secondaryAction?: React.ReactNode;
  /** The title names the dialog, and the dialog is the frame. */
  inDialog?: boolean;
};

export function GoalForm({ goal, draft, defaultPriority, pending = false, error = null, onLeave, onSaved, onReload, onBack, secondaryAction, inDialog = false }: GoalFormProps) {
  const id = useId();
  const save = useSaveGoal();
  const keyFor = useIdempotencyKey();
  const { data: risk, isError: riskFailed } = useRiskAssessment();
  // The version that this form started from. A newer one from elsewhere must not be replaced unnoticed.
  const [basis, setBasis] = useState(goal);
  const [newer, setNewer] = useState<{ goal: Goal; changes: Change[] } | null>(null);
  // A saved allocation is the user's own, so only a new goal starts with the suggestion.
  const [followsSuggestion, setFollowsSuggestion] = useState(draft?.followsSuggestion ?? goal === null);
  const { control, register, handleSubmit, getValues, setValue, setError, clearErrors, setFocus, trigger, reset, formState: { errors, isSubmitted } } = useForm<GoalValues, unknown, FormOutput>({
    defaultValues: draft?.values ?? (goal === null
      ? { name: "", targetAmount: "", targetDate: "", priority: Math.min(defaultPriority, LOWEST_PRIORITY), liquidityNeed: "", targetAllocation: NO_SHARES }
      : toForm(goal)),
    resolver: validate,
  });

  const [targetDate, targetAmount, liquidityNeed, shares] = useWatch({ control, name: ["targetDate", "targetAmount", "liquidityNeed", "targetAllocation"] });
  const maxInstrumentRiskLevel = risk?.maxInstrumentRiskLevel;
  const suggestion = useMemo(() => suggest({ targetDate, targetAmount, liquidityNeed }, maxInstrumentRiskLevel), [targetDate, targetAmount, liquidityNeed, maxInstrumentRiskLevel]);
  useEffect(() => {
    if (!followsSuggestion || suggestion === null) return;
    setValue("targetAllocation", suggestion.shares);
    clearErrors("targetAllocation"); // A suggestion is always valid.
  }, [followsSuggestion, suggestion, setValue, clearErrors]);

  const outcome = useRef<HTMLDivElement>(null);
  const failure = save.error;
  useEffect(() => {
    // Enter saves from any field, also from one far above what the form answers. A rejected field has the focus instead.
    if (failure !== null && fieldErrorsOf(failure, FIELDS).length === 0) outcome.current?.scrollIntoView({ block: "nearest" });
  }, [failure, newer]);

  useEffect(() => () => onLeave?.(basis, { values: getValues(), followsSuggestion }), [basis, followsSuggestion, getValues, onLeave]);

  function submit(form: FormOutput) {
    const input = toRequest(form);
    if (isOnRecord(input, basis)) return onSaved();

    save.mutate({ goal: basis, input, idempotencyKey: keyFor([basis?.id, basis?.version, input]) }, {
      onSuccess: onSaved,
      onError: (reason) => {
        const rejected = fieldErrorsOf(reason, FIELDS);
        for (const { name, message } of rejected) setError(name, { message });
        if (rejected[0]) focusOn(rejected[0].name);
        if (basis !== null && isOutdated(reason)) {
          void onReload(basis.id).then((latest) => {
            if (latest === undefined) return;
            setBasis(latest);
            setNewer(latest && { goal: latest, changes: changesIn(latest, basis) });
          });
        }
      },
    });
  }

  function takeLatest({ goal: latest }: { goal: Goal }) {
    // The fields are registered again when this is on screen, and only then can one be focused.
    flushSync(() => {
      reset(toForm(latest));
      setFollowsSuggestion(false);
      setNewer(null);
      save.reset();
    });
    setFocus("name");
  }

  const focusOn = (name: (typeof FIELDS)[number]) => setFocus(name === "targetAllocation" ? `targetAllocation.${ASSET_CLASSES[0]}` : name);

  function changeShare() {
    setFollowsSuggestion(false);
    // Changing one share only checks that share again, not the total.
    if (isSubmitted) void trigger("targetAllocation");
  }

  /** The form focuses its first invalid field, but the total belongs to none of them. */
  function explain(invalid: FieldErrors<GoalValues>) {
    if (FIELDS.find((name) => invalid[name]) === "targetAllocation" && invalid.targetAllocation?.message) focusOn("targetAllocation");
  }

  // Read-only instead of disabled: a disabled field cannot take the focus when the API rejects it.
  const busy = pending || save.isPending;
  const total = totalOf(shares);
  const totalError = errors.targetAllocation?.message;
  const today = todayInJakarta();
  const title = basis === null ? "Tujuan baru" : "Ubah tujuan";
  return (
    <form noValidate aria-labelledby={inDialog ? undefined : `${id}-title`} className="grid gap-6" onSubmit={(event) => void handleSubmit(submit, explain)(event)}>
      <div className={cn("grid gap-6", !inDialog && PANEL)}>
        {inDialog
          ? <DialogTitle className="pr-12">{title}</DialogTitle>
          : <h2 id={`${id}-title`} data-slot="goal-title" tabIndex={-1} className="m-0 text-section font-strong tracking-title scroll-mt-32 outline-none">{title}</h2>}
        <Field label="Nama tujuan" hint="Misalnya dana darurat, biaya wisuda, atau DP rumah." error={errors.name?.message} className={FIELD_LAYOUT}>
          {(props) => <Input {...props} maxLength={80} autoComplete="off" readOnly={busy} {...register("name")} />}
        </Field>
        <Controller
          control={control}
          name="targetAmount"
          render={({ field }) => (
            <Field label="Target" hint="Jumlah uang yang ingin terkumpul." error={errors.targetAmount?.message} className={FIELD_LAYOUT}>
              {(props) => <MoneyInput {...props} {...field} readOnly={busy} />}
            </Field>
          )}
        />
        <Field label="Tanggal target" hint="Kapan uangnya akan dipakai. Kalau belum pasti, pilih tanggal yang paling awal." error={errors.targetDate?.message} className={FIELD_LAYOUT}>
          {(props) => <Input {...props} type="date" min={today} max={addMonths(today, MAX_PROJECTION_MONTHS)} readOnly={busy} {...register("targetDate")} />}
        </Field>
        <Controller
          control={control}
          name="priority"
          render={({ field: { value, onChange, onBlur, ref } }) => (
            <Field label="Prioritas" hint="Tujuan yang lebih penting didahulukan saat uangnya terbatas." error={errors.priority?.message} className={FIELD_LAYOUT}>
              {({ id: triggerId, "aria-invalid": invalid, "aria-describedby": describedBy }) => (
                <Select value={String(value)} onValueChange={(next) => onChange(Number(next))} disabled={busy}>
                  <SelectTrigger id={triggerId} aria-invalid={invalid} aria-describedby={describedBy} ref={ref} onBlur={onBlur}><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(PRIORITIES).map(([priority, label]) => <SelectItem key={priority} value={priority}>{label}</SelectItem>)}</SelectContent>
                </Select>
              )}
            </Field>
          )}
        />
        <Controller
          control={control}
          name="liquidityNeed"
          render={({ field }) => (
            <Field optional label="Kebutuhan likuiditas" hint="Bagian dari target yang harus tetap mudah dicairkan, misalnya karena bisa terpakai lebih awal. Kosongkan kalau tidak ada." error={errors.liquidityNeed?.message} className={FIELD_LAYOUT}>
              {(props) => <MoneyInput {...props} {...field} readOnly={busy} />}
            </Field>
          )}
        />
      </div>

      <fieldset className={cn("m-0 grid min-w-0 gap-5 border-0 p-0", inDialog ? "border-t border-border pt-6" : PANEL)} aria-describedby={`${id}-allocation-hint`}>
        <legend className="text-section font-strong tracking-title float-left w-full p-0">Target alokasi</legend>
        <div className="grid justify-items-start gap-3">
          <p id={`${id}-allocation-hint`} className="m-0 text-sm leading-relaxed text-muted-foreground">
            Porsi tiap kelas aset untuk tujuan ini. {suggestion === null
              ? riskFailed ? "Saran belum tersedia karena profil risikomu belum dapat dimuat." : risk === null ? "Saran baru tersedia setelah profil risikomu dinilai." : "Isi tanggal target untuk mendapat saran."
              : `${followsSuggestion ? "Isian ini adalah saran" : "Ada saran"} untuk sisa waktu ${suggestion.monthsRemaining} bulan dan tingkat risiko paling tinggi ${suggestion.maxInstrumentRiskLevel} dari 7. Saran ini hanya titik awal, bukan rekomendasi untuk membeli.`}
          </p>
          {suggestion !== null && !followsSuggestion && <Button variant="secondary" disabled={busy} onClick={() => setFollowsSuggestion(true)}>Pakai saran</Button>}
        </div>
        <div className="grid gap-3">
          {ASSET_CLASSES.map((assetClass) => {
            const message = errors.targetAllocation?.[assetClass]?.message;
            const inputId = `${id}-${assetClass}`;
            return (
              <div key={assetClass} className="grid grid-cols-[minmax(0,1fr)_7rem] items-center gap-x-4 gap-y-1.5">
                <label htmlFor={inputId} className="text-sm">{ASSET_CLASS_LABELS[assetClass]}</label>
                <div className="relative">
                  <Input
                    id={inputId}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0"
                    readOnly={busy}
                    className="pr-9 text-right tabular-nums"
                    aria-invalid={message !== undefined || totalError !== undefined}
                    aria-describedby={message ? `${inputId}-error` : totalError ? `${id}-total-error` : undefined}
                    {...register(`targetAllocation.${assetClass}`, { onChange: changeShare })}
                  />
                  <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">%</span>
                </div>
                {message && <p id={`${inputId}-error`} className="col-span-full m-0 text-sm text-negative">{message}</p>}
              </div>
            );
          })}
        </div>
        <div className="grid gap-2 border-t border-border pt-4">
          <p className="m-0 flex justify-between gap-4 text-sm font-strong">Jumlah <span className="tabular-nums">{formatPercent(total) ?? "—"}</span></p>
          {totalError && <p id={`${id}-total-error`} className="m-0 text-sm text-negative">{totalError}</p>}
        </div>
      </fieldset>

      <div ref={outcome} className="grid gap-6">
        {newer !== null && newer.changes.length > 0 && (
          <section aria-labelledby={`${id}-latest`} className="grid justify-items-start gap-4 rounded-lg bg-warning/10 p-4 sm:p-5">
            <h3 id={`${id}-latest`} className="m-0 text-base font-strong">Yang berubah di versi terbaru</h3>
            <dl className="m-0 grid w-full gap-4 sm:grid-cols-2">{newer.changes.map(({ term, value }) => <Figure key={term} term={term} className="text-sm">{value}</Figure>)}</dl>
            <Button variant="secondary" disabled={busy} onClick={() => takeLatest(newer)}>Pakai versi terbaru</Button>
          </section>
        )}

        <StepActions pending={busy} error={failure ? describeSaveError(failure, basis) : error} onBack={onBack}>
          {secondaryAction}
          <OnlineButton type="submit" size="lg" disabled={busy}>{busy ? "Menyimpan…" : "Simpan tujuan"}</OnlineButton>
        </StepActions>
      </div>
    </form>
  );
}

const PANEL = "rounded-xl bg-card shadow-lit p-5 sm:p-6";
const FIELD_LAYOUT = "sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)] sm:gap-8";

function describeSaveError(error: unknown, basis: Goal | null) {
  if (!isOutdated(error)) return describeApiError(error);
  return basis === null
    ? "Tujuan ini sudah diarsipkan dari tempat lain, jadi isian ini belum disimpan. Simpan lagi untuk membuatnya sebagai tujuan baru."
    : "Tujuan ini sudah diubah dari tempat lain, jadi isian ini belum disimpan. Periksa lagi, lalu simpan kalau isian ini yang benar.";
}

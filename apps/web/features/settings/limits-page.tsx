"use client";

import { ExposureLimitsFormSchema, MoneyAmountSchema, type AssetClass, type ExposureLimitsForm, type Settings } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { DEFAULT_SETTINGS } from "@iuno/domain/profile";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { Money, Percent } from "@/components/data/values";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { DecimalInput, MoneyInput } from "@/components/ui/money-input";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { InstrumentChoice } from "@/features/recommendations/instrument-choice";
import { describeApiError } from "@/lib/api/errors";
import { INSTRUMENT_CLASS_LABELS } from "@/lib/asset-classes";
import { signOf } from "@/lib/format";
import { useFinancialBaseline } from "@/lib/queries/financial-baseline";
import { useInstruments } from "@/lib/queries/instruments";
import { usePortfolioSummary } from "@/lib/queries/portfolio";
import { useSaveSettings, useSettings, useSettingsDraft } from "@/lib/queries/settings";
import { SETTINGS_PAGE } from "@/lib/settings-address";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { RISK_PROFILE_PAGE } from "./profile-page";
import { SaveActions, Section } from "./section";

type LimitedClass = Exclude<AssetClass, "cash">;
const CLASSES = Object.keys(INSTRUMENT_CLASS_LABELS) as LimitedClass[];
const PERCENT_FRACTION_DIGITS = 2;
const MOST_EXCLUDED = 200;
const CARD = "grid gap-6 rounded-xl bg-card p-5 shadow-lit sm:p-7";

/** What Iuno may never suggest, whatever the analysis says. */
export function LimitsPage() {
  const { data, error, isFetching, refetch } = useSettings();
  return (
    <div className="grid gap-10">
      <PageHeader back={{ href: SETTINGS_PAGE, label: "Pengaturan" }} title="Batas investasi" about="Batas untuk setiap pembelian yang disarankan Iuno. Batas ini tidak pernah menyuruhmu menjual." />
      <div className="grid max-w-[760px] gap-12">
        {data !== undefined
          ? <><Shares settings={data} /><CashReserve settings={data} /><Exclusions settings={data} /></>
          : error !== null
            ? <ErrorState title="Batas investasi belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />
            : <div role="status" aria-busy="true" className="grid gap-4"><span className="sr-only">Memuat batas investasi…</span><Skeleton className="h-96 rounded-xl" /><Skeleton className="h-48 rounded-xl" /></div>}
      </div>
    </div>
  );
}

/** The first error of each field, by its path such as "maxAssetClassExposure.equity". */
const errorsOf = (form: ExposureLimitsForm) =>
  Object.fromEntries((ExposureLimitsFormSchema.safeParse(form).error?.issues ?? []).toReversed().map(({ path, message }) => [path.join("."), message]));

function Shares({ settings }: { settings: Settings }) {
  const id = useId();
  const draft = useSettingsDraft(settings, ({ maxAssetClassExposure, maxIssuerExposure }) => ({ maxAssetClassExposure, maxIssuerExposure }));
  const [wasSent, setWasSent] = useState(false);
  const { data: summary, isPending: isSummaryPending } = usePortfolioSummary();
  const { values } = draft;
  const errors = wasSent ? errorsOf(values) : {};
  const isDefault = CLASSES.every((name) => values.maxAssetClassExposure[name] === DEFAULT_SETTINGS.maxAssetClassExposure[name]) && values.maxIssuerExposure === DEFAULT_SETTINGS.maxIssuerExposure;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const [first] = Object.keys(errorsOf(values)).toReversed();
    setWasSent(first !== undefined);
    if (first !== undefined) document.getElementById(`${id}-${first}`)?.focus();
    else if (draft.isDirty) draft.submit(() => toast.success("Batas porsi tersimpan", "Rekomendasi berikutnya memakai batas ini."));
    else toast.info("Batas porsi tidak berubah");
  }

  return (
    <Section title="Batas porsi" about={<>Bagian terbesar dari seluruh portofoliomu yang boleh dicapai lewat pembelian baru. Batas dari <Link href={RISK_PROFILE_PAGE} className="text-iuno-blue-soft underline underline-offset-4">profil risikomu</Link> tetap berlaku; yang dipakai selalu yang lebih ketat. Kas tidak dibatasi.</>}>
      <form noValidate className={CARD} onSubmit={submit}>
        <fieldset className="m-0 grid min-w-0 gap-6 border-0 p-0">
          <legend className="float-left w-full p-0 text-sm font-strong">Per kelas aset</legend>
          {CLASSES.map((name) => (
            <ShareField
              key={name}
              id={`${id}-maxAssetClassExposure.${name}`}
              label={INSTRUMENT_CLASS_LABELS[name]}
              hint={isSummaryPending ? <SkeletonText like="Porsimu sekarang 10,00%." /> : <ShareEffect limit={values.maxAssetClassExposure[name]} current={summary && (summary.allocation.find(({ assetClass }) => assetClass === name)?.percent ?? (summary.allocation.length > 0 ? "0" : undefined))} />}
              error={errors[`maxAssetClassExposure.${name}`]}
              value={values.maxAssetClassExposure[name]}
              isSaving={draft.isSaving}
              onChange={(value) => draft.change({ ...values, maxAssetClassExposure: { ...values.maxAssetClassExposure, [name]: value } })}
            />
          ))}
        </fieldset>
        <div className="border-t border-border pt-6">
          <ShareField
            id={`${id}-maxIssuerExposure`}
            label="Per perusahaan"
            hint="Untuk saham dan obligasi korporasi dari satu perusahaan, supaya kegagalan satu perusahaan tidak menghabiskan portofoliomu. Reksa dana dan obligasi negara hanya memakai batas kelas asetnya."
            error={errors.maxIssuerExposure}
            value={values.maxIssuerExposure}
            isSaving={draft.isSaving}
            onChange={(maxIssuerExposure) => draft.change({ ...values, maxIssuerExposure })}
          />
        </div>
        <SaveActions draft={{ ...draft, discard: () => { setWasSent(false); draft.discard(); } }} label="Simpan batas porsi" />
        {!isDefault && <Button variant="link" className="justify-self-start px-0" onClick={() => draft.change({ maxAssetClassExposure: DEFAULT_SETTINGS.maxAssetClassExposure, maxIssuerExposure: DEFAULT_SETTINGS.maxIssuerExposure })}>Isi dengan batas bawaan Iuno</Button>}
      </form>
    </Section>
  );
}

function ShareField({ value, isSaving, onChange, ...field }: { id: string; label: string; hint: React.ReactNode; error: string | undefined; value: string; isSaving: boolean; onChange: (value: string) => void }) {
  return (
    <Field {...field} className="xs:grid-cols-[minmax(0,1fr)_7.5rem] xs:gap-6">
      {(control) => (
        <div className="relative">
          <DecimalInput {...control} value={value} fractionDigits={PERCENT_FRACTION_DIGITS} readOnly={isSaving} className="pr-9 text-right" onChange={onChange} />
          <span aria-hidden="true" className="pointer-events-none absolute top-0 right-3 flex h-touch items-center text-sm text-muted-foreground">%</span>
        </div>
      )}
    </Field>
  );
}

/** What the limit means for the portfolio as it is now. `current` is undefined without one. */
function ShareEffect({ limit, current }: { limit: string; current: string | undefined }) {
  if (limit === "" || current === undefined) return limit !== "" && Number(limit) === 0 ? "Tidak akan pernah disarankan." : null;
  const isAbove = parseDecimal(current, PERCENT_FRACTION_DIGITS) > parseDecimal(limit, PERCENT_FRACTION_DIGITS);
  const now = <>Porsimu sekarang <Percent value={current} /></>;
  if (Number(limit) === 0) return Number(current) === 0 ? "Tidak akan pernah disarankan." : <>{now}. Tidak akan disarankan lagi, dan yang sudah kamu punya tidak perlu dijual.</>;
  return isAbove ? <>{now}, sudah di atas batas ini. Iuno berhenti menyarankan pembelian di sini, dan yang sudah kamu punya tidak perlu dijual.</> : <>{now}.</>;
}

function CashReserve({ settings }: { settings: Settings }) {
  const id = useId();
  const draft = useSettingsDraft(settings, ({ cashBuffer }) => ({ cashBuffer }));
  const [wasSent, setWasSent] = useState(false);
  const { cashBuffer } = draft.values;
  const error = wasSent && cashBuffer === "" ? "Isi nominalnya, atau 0 kalau tidak perlu." : undefined;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setWasSent(cashBuffer === "");
    if (cashBuffer === "") document.getElementById(id)?.focus();
    else if (draft.isDirty) draft.submit(() => toast.success("Cadangan kas tersimpan", "Rekomendasi berikutnya memakai nominal ini."));
    else toast.info("Cadangan kas tidak berubah");
  }

  return (
    <Section title="Cadangan kas" about="Uang yang tidak boleh dipakai membeli, di luar dana darurat. Dana daruratmu sudah dijaga sendiri, jadi 0 juga tidak apa-apa.">
      <form noValidate className={CARD} onSubmit={submit}>
        <Field id={id} label="Yang selalu disisihkan" hint={<ReserveEffect reserve={cashBuffer} />} error={error} className="xs:grid-cols-[minmax(0,1fr)_13rem] xs:gap-6">
          {(control) => <MoneyInput {...control} value={cashBuffer} readOnly={draft.isSaving} onChange={(value) => draft.change({ cashBuffer: value })} />}
        </Field>
        <SaveActions draft={{ ...draft, discard: () => { setWasSent(false); draft.discard(); } }} label="Simpan cadangan" />
      </form>
    </Section>
  );
}

/** It is taken from what can be invested each time, which is never more than the monthly budget. */
function ReserveEffect({ reserve }: { reserve: string }) {
  const { data: baseline } = useFinancialBaseline();
  const rule = "Dikurangkan setiap kali Iuno menghitung uang yang bisa diinvestasikan.";
  if (baseline == null || !MoneyAmountSchema.safeParse(reserve).success) return rule;
  const [budgetMinor, reserveMinor] = [baseline.investableBudget, reserve].map((value) => parseDecimal(value, MONEY_FRACTION_DIGITS)) as [bigint, bigint];
  if (signOf(reserve) === 0 || signOf(baseline.investableBudget) === 0) return rule;
  return reserveMinor >= budgetMinor
    ? <span className="text-warning">Budget investasimu <Money value={baseline.investableBudget} /> per bulan. Dengan cadangan sebesar ini, Iuno tidak akan menyarankan pembelian apa pun.</span>
    : <>{rule} Dari budget <Money value={baseline.investableBudget} /> per bulan, paling banyak <Money value={formatDecimal(budgetMinor - reserveMinor, MONEY_FRACTION_DIGITS)} /> yang bisa disarankan.</>;
}

function Exclusions({ settings }: { settings: Settings }) {
  const { data: instruments } = useInstruments();
  const save = useSaveSettings();
  const keyFor = useIdempotencyKey();
  // What is being saved is shown right away.
  const { excludedInstrumentIds, excludedIssuers } = { ...settings, ...(save.isPending ? save.variables.changes : {}) };

  function change(changes: Partial<Pick<Settings, "excludedInstrumentIds" | "excludedIssuers">>) {
    if (save.isPending) return;
    save.mutate({ settings, changes, idempotencyKey: keyFor([settings.version, changes]) }, {
      onSuccess: () => toast.success("Daftar larangan tersimpan"),
      onError: (error) => toast.error("Daftar larangan belum berubah", describeApiError(error)),
    });
  }

  return (
    <Section title="Daftar larangan" about="Yang ada di sini tidak pernah disarankan untuk dibeli, sebagus apa pun nilainya. Yang sudah kamu punya tetap dihitung di portofoliomu. Perubahan langsung tersimpan.">
      <div className={CARD}>
        <InstrumentChoice label="Instrumen" optional={false} hint="Satu produk tertentu, misalnya satu saham atau satu reksa dana." instruments={instruments} unavailable={[]} selected={excludedInstrumentIds} max={MOST_EXCLUDED} disabled={false} onChange={(ids) => change({ excludedInstrumentIds: ids })} />
        <div className="border-t border-border pt-6"><IssuerChoice issuers={excludedIssuers} known={(instruments ?? []).flatMap(({ issuerOrManager }) => issuerOrManager === null ? [] : [issuerOrManager])} onChange={(names) => change({ excludedIssuers: names })} /></div>
      </div>
    </Section>
  );
}

/** As the API compares names. */
const keyOf = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** `known` has the name of every instrument in the catalog, so also twice. */
function IssuerChoice({ issuers, known, onChange }: { issuers: readonly string[]; known: readonly string[]; onChange: (issuers: string[]) => void }) {
  const id = useId();
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);

  function add(event: React.FormEvent) {
    event.preventDefault();
    const wanted = name.trim().replace(/\s+/g, " ");
    const problem = wanted === "" ? "Tulis nama penerbit atau manajer investasinya."
      : wanted.length > 120 ? "Namanya terlalu panjang. Pakai paling banyak 120 karakter."
      : issuers.some((issuer) => keyOf(issuer) === keyOf(wanted)) ? "Nama ini sudah ada di daftar."
      : issuers.length >= MOST_EXCLUDED ? `Paling banyak ${MOST_EXCLUDED} nama.` : undefined;
    setError(problem);
    input.current?.focus();
    if (problem !== undefined) return;
    onChange([...issuers, wanted]);
    setName("");
  }

  return (
    <div role="group" aria-labelledby={`${id}-title`} className="grid gap-3">
      <div className="grid gap-1">
        <h3 id={`${id}-title`} className="m-0 text-sm font-strong">Penerbit dan manajer investasi</h3>
        <p className="m-0 text-xs leading-relaxed text-muted-foreground">Semua produk dari nama itu. Selama daftar ini berisi, produk yang penerbitnya belum tercatat juga tidak disarankan.</p>
      </div>
      {issuers.length > 0 && (
        <ul className="m-0 grid list-none gap-2 p-0">
          {issuers.map((issuer) => {
            const count = known.filter((candidate) => keyOf(candidate) === keyOf(issuer)).length;
            return (
              <li key={issuer} className="flex items-center justify-between gap-3 rounded-md bg-iuno-blue/8 py-1 pr-1 pl-3">
                <span className="grid min-w-0 gap-0.5 text-sm"><strong className="font-strong wrap-anywhere">{issuer}</strong><span className="text-xs text-muted-foreground">{count === 0 ? "Belum ada produknya di katalog. Periksa ejaannya." : `${count} produk di katalog`}</span></span>
                <IconButton icon="close" label={`Lepas ${issuer}`} onClick={() => { onChange(issuers.filter((other) => other !== issuer)); input.current?.focus(); }} />
              </li>
            );
          })}
        </ul>
      )}
      <form noValidate className="flex flex-wrap items-start gap-3" onSubmit={add}>
        <Field id={`${id}-name`} label="Nama yang dilarang" error={error} className="flex-[1_1_220px]">
          {(control) => <Input {...control} ref={input} list={`${id}-known`} autoComplete="off" value={name} onChange={(event) => { setName(event.target.value); setError(undefined); }} />}
        </Field>
        <Button type="submit" variant="secondary" className="mt-8 max-xs:mt-0 max-xs:w-full">Tambah nama</Button>
        <datalist id={`${id}-known`}>{[...new Set(known)].sort((left, right) => left.localeCompare(right)).map((option) => <option key={option} value={option} />)}</datalist>
      </form>
    </div>
  );
}

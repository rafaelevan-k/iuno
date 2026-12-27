"use client";

import { ReplaceSettingsSchema, type AiUsage, type Settings } from "@iuno/contracts";
import { parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import Link from "next/link";
import { useId, useState } from "react";
import { Money } from "@/components/data/values";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { AI_FAILURE_REASONS } from "@/lib/ai-reasons";
import { describeApiError } from "@/lib/api/errors";
import { signOf } from "@/lib/format";
import type { LegalDocument } from "@/lib/legal-documents";
import { useAiModels, useAiUsage } from "@/lib/queries/ai";
import { useIsLoading } from "@/lib/queries/use-is-loading";
import { useSaveSettings, useSettings, useSettingsDraft } from "@/lib/queries/settings";
import { SETTINGS_PAGE } from "@/lib/settings-address";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { ModelList } from "./model-list";
import { SaveActions, Section } from "./section";

const CARD = "grid gap-6 rounded-xl bg-card p-5 shadow-lit sm:p-7";

/** Who may write for the user, for how much, and what it cost so far. */
export function AiSettingsPage({ privacyNotice }: { privacyNotice: LegalDocument }) {
  const settings = useSettings();
  const models = useAiModels();
  const usage = useAiUsage();
  // What stands in the way of AI is said above everything else.
  const isLoading = useIsLoading(settings, models, usage);
  return (
    <div className="grid gap-10">
      <PageHeader back={{ href: SETTINGS_PAGE, label: "Pengaturan" }} title="AI" about={<>AI hanya menulis penjelasan rekomendasi dan jawaban di <Link href="/assistant" className="text-iuno-blue-soft underline underline-offset-4">Assistant</Link>. Semua angkanya dihitung Iuno sendiri.</>} />
      {settings.data === undefined || isLoading
        ? settings.error === null
          ? <div role="status" aria-busy="true" className="grid max-w-[760px] gap-4"><span className="sr-only">Memuat pengaturan AI…</span><Skeleton className="h-24 rounded-xl" /><Skeleton className="h-96 rounded-xl" /></div>
          : <ErrorState title="Pengaturan AI belum dapat dimuat" description={describeApiError(settings.error)} retrying={settings.isFetching} onRetry={() => void settings.refetch()} />
        : <div className="grid items-start gap-x-14 gap-y-12 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="grid min-w-0 gap-12">
            <MainSwitch settings={settings.data} usage={usage.data} />
            <Section title="Model" about="Model utama yang menulis. Model cadangan hanya ditanya saat yang utama terganggu. Tanpa cadangan, tidak ada data yang pindah ke penyedia lain.">
              {models.data !== undefined ? <ModelList models={models.data.items} settings={settings.data} privacyNotice={privacyNotice} />
                : models.error !== null ? <Retry what="Daftar model" query={models} />
                : <Skeleton className="h-96 rounded-xl" />}
            </Section>
            <Section title="API key" about="API key tidak bisa diisi dari halaman ini. Key hanya dibaca dari berkas .env di server, dan tidak pernah dikirim ke browser. Setelah menambah key, nyalakan ulang API-nya, lalu pilih modelnya di atas.">{null}</Section>
          </div>
          <div className="grid min-w-0 gap-12">
            <Budget settings={settings.data} usage={usage.data} />
            <Section title="Pemakaian bulan ini">
              {usage.data !== undefined ? <Usage usage={usage.data} /> : usage.error !== null ? <Retry what="Pemakaiannya" query={usage} /> : <Skeleton className="h-40 rounded-xl" />}
            </Section>
          </div>
        </div>}
    </div>
  );
}

const Retry = ({ what, query: { error, isFetching, refetch } }: { what: string; query: { error: Error | null; isFetching: boolean; refetch: () => unknown } }) => (
  <div role="alert" className="flex flex-wrap items-center gap-4 text-sm"><p className="m-0">{what} belum bisa dimuat. {describeApiError(error)}</p><Button variant="secondary" disabled={isFetching} onClick={() => void refetch()}>{isFetching ? "Memuat…" : "Coba lagi"}</Button></div>
);

function MainSwitch({ settings, usage }: { settings: Settings; usage: AiUsage | undefined }) {
  const id = useId();
  const save = useSaveSettings();
  const keyFor = useIdempotencyKey();
  // What is being saved is shown right away.
  const isOn = save.isPending ? save.variables.changes.aiEnabled ?? settings.aiEnabled : settings.aiEnabled;

  function change(aiEnabled: boolean) {
    if (save.isPending) return;
    save.mutate({ settings, changes: { aiEnabled }, idempotencyKey: keyFor([settings.version, aiEnabled]) }, {
      onSuccess: () => toast.success(aiEnabled ? "AI dinyalakan" : "AI dimatikan"),
      onError: (error) => toast.error("Belum tersimpan", describeApiError(error)),
    });
  }

  return (
    <div className="flex items-start justify-between gap-4 rounded-xl bg-card p-5 shadow-lit sm:px-7">
      <div className="grid min-w-0 gap-1">
        <label htmlFor={id} className="cursor-pointer font-strong">Pakai AI</label>
        <p id={`${id}-about`} className="m-0 text-sm leading-relaxed text-muted-foreground">Kalau dimatikan, tidak ada data yang dikirim ke penyedia mana pun. Rekomendasi tetap bisa diminta, dengan kalimat penjelasan dari Iuno.</p>
        <p role="status" className="m-0 text-sm leading-relaxed">{!isOn || usage === undefined || usage.obstacle === "turned_off" ? "" : usage.obstacle === null ? `Siap dipakai dengan ${usage.model.name} dari ${usage.model.provider.name}.` : <span className="text-warning">Belum bisa dipakai, karena {AI_FAILURE_REASONS[usage.obstacle]}.</span>}</p>
      </div>
      {/* Disabling it while it is saved would take the focus away. */}
      <Switch id={id} aria-describedby={`${id}-about`} checked={isOn} onCheckedChange={change} className="mt-0.5" />
    </div>
  );
}

function Budget({ settings, usage }: { settings: Settings; usage: AiUsage | undefined }) {
  const id = useId();
  const draft = useSettingsDraft(settings, ({ monthlyAiBudget }) => ({ monthlyAiBudget }));
  const [wasSent, setWasSent] = useState(false);
  const { monthlyAiBudget: budget } = draft.values;
  const wrong = budget === "" ? "Isi budgetnya, atau 0 untuk tidak memakai AI." : ReplaceSettingsSchema.shape.monthlyAiBudget.safeParse(budget).error?.issues[0]?.message;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setWasSent(wrong !== undefined);
    if (wrong !== undefined) document.getElementById(id)?.focus();
    else if (draft.isDirty) draft.submit(() => toast.success("Budget AI tersimpan"));
    else toast.info("Budget AI tidak berubah");
  }

  return (
    <Section title="Budget per bulan" about="Gabungan semua penyedia, paling tinggi Rp1.000.000. AI berhenti sebelum budget ini terlewati.">
      <form noValidate className={CARD} onSubmit={submit}>
        <Field id={id} label="Paling banyak" hint={wrong === undefined && <BudgetEffect budget={budget} estimate={usage?.estimate ?? null} />} error={wasSent ? wrong : undefined}>
          {(control) => <MoneyInput {...control} value={budget} readOnly={draft.isSaving} onChange={(monthlyAiBudget) => draft.change({ monthlyAiBudget })} />}
        </Field>
        <SaveActions draft={{ ...draft, discard: () => { setWasSent(false); draft.discard(); } }} label="Simpan budget" />
      </form>
    </Section>
  );
}

/** How far it reaches with the model in use. */
function BudgetEffect({ budget, estimate }: { budget: string; estimate: AiUsage["estimate"] }) {
  if (signOf(budget) === 0) return "Dengan budget 0, AI tidak dipakai.";
  if (estimate === null || signOf(estimate.typical) === 0) return null;
  const [budgetMinor, typicalMinor, maximumMinor] = [budget, estimate.typical, estimate.maximum].map((value) => parseDecimal(value, MONEY_FRACTION_DIGITS)) as [bigint, bigint, bigint];
  return budgetMinor < maximumMinor
    ? <span className="text-warning">Terlalu kecil: satu rekomendasi bisa memakai sampai <Money value={estimate.maximum} fractionDigits={0} />.</span>
    : <>Cukup untuk sekitar {(budgetMinor / typicalMinor).toLocaleString("id-ID")} rekomendasi dengan model yang dipakai sekarang.</>;
}

function Usage({ usage: { budget, byModel, idrPerUsd } }: { usage: AiUsage }) {
  const providers = byModel.map(({ provider }) => provider).filter((provider, index, all) => all.findIndex(({ id }) => id === provider.id) === index);
  return (
    <div className="grid gap-6">
      <div className="grid gap-3">
        <p className="m-0 text-2xl font-semibold tracking-hero tabular-nums"><Money value={budget.used} fractionDigits={0} /> <span className="text-sm font-normal tracking-normal text-muted-foreground">dari <Money value={budget.limit} fractionDigits={0} /></span></p>
        <Progress aria-label="Budget AI yang terpakai" value={Number(budget.used)} max={Number(budget.limit) || 1} />
        {signOf(budget.uncertain) > 0 && <p className="m-0 text-xs leading-relaxed text-muted-foreground"><Money value={budget.uncertain} fractionDigits={0} /> di antaranya untuk permintaan yang masih berjalan atau biayanya belum diketahui.</p>}
      </div>
      {byModel.length === 0
        ? <p className="m-0 text-sm text-muted-foreground">Belum ada yang ditanyakan ke AI bulan ini.</p>
        : <>
          {providers.map((provider) => (
            <section key={provider.id} aria-label={provider.name} className="grid gap-2 border-t border-border pt-4">
              <h3 className="m-0 text-sm font-strong">{provider.name}</h3>
              <dl className="m-0 grid gap-3 text-sm">
                {byModel.filter((entry) => entry.provider.id === provider.id).map(({ model, requests, failed, cost }) => (
                  <div key={model} className="flex flex-wrap items-baseline justify-between gap-x-4">
                    <dt className="min-w-0 wrap-anywhere text-muted-foreground">{model}</dt>
                    <dd className="m-0 font-strong"><Money value={cost} fractionDigits={0} /></dd>
                    <dd className="m-0 w-full text-xs text-muted-foreground">{requests} permintaan{failed > 0 && `, ${failed} tanpa jawaban yang bisa dipakai`}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          <p className="m-0 text-xs leading-relaxed text-muted-foreground">Penyedia menagih dalam dolar AS. Iuno menghitungnya dengan <Money value={idrPerUsd} fractionDigits={0} /> per dolar.</p>
        </>}
    </div>
  );
}

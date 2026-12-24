"use client";

import type { ScenarioOptions } from "@iuno/contracts";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/icons";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { ErrorState } from "@/components/states/page-states";
import { describeApiError } from "@/lib/api/errors";
import { changeAddress } from "@/lib/change-address";
import { useScenarioOptions } from "@/lib/queries/scenarios";
import { useSettled } from "@/lib/use-settled";
import { CUSTOM, readScenarioAddress, writeScenario, type ScenarioChoice } from "./scenario-address";
import { ScenarioChooser } from "./scenario-chooser";
import { ScenarioFields } from "./scenario-fields";
import { ScenarioOutcome } from "./scenario-outcome";
import { NO_CHANGE, readForm, type ScenarioForm } from "./scenario-values";

/** The address follows what is typed once it can be used, so reloading or sharing the page shows the same. */
function CustomScenario({ initial, limits }: { initial: ScenarioForm; limits: ScenarioOptions["limits"] }) {
  const [form, setForm] = useState(initial);
  const settled = useSettled(form);
  const { parameters } = useMemo(() => readForm(settled, limits), [settled, limits]);
  const { errors } = readForm(form, limits);
  useEffect(() => { if (parameters !== null) changeAddress((url) => writeScenario(url, CUSTOM, parameters)); }, [parameters]);
  return (
    <>
      <section aria-labelledby="scenario-custom" className="grid gap-5 rounded-xl border border-border bg-panel p-4 xs:p-5 sm:p-6">
        <h2 id="scenario-custom" className="m-0 font-display text-2xl font-normal tracking-title">Yang berubah</h2>
        <ScenarioFields form={form} limits={limits} errors={errors} onChange={(part) => setForm((now) => ({ ...now, ...part }))} />
      </section>
      <ScenarioOutcome parameters={parameters} />
    </>
  );
}

function Simulation({ options: { presets, limits } }: { options: ScenarioOptions }) {
  const { choice, form } = readScenarioAddress(useSearchParams());
  const preset = presets.find(({ id }) => id === choice);
  const choose = (next: ScenarioChoice) => changeAddress((url) => writeScenario(url, next, preset?.parameters ?? NO_CHANGE));
  return (
    <>
      <ScenarioChooser presets={presets} choice={choice} onChoose={choose} />
      {choice === CUSTOM
        ? <CustomScenario initial={form} limits={limits} />
        : preset
          ? <ScenarioOutcome parameters={preset.parameters} />
          : <p className="m-0 text-sm leading-relaxed text-muted-foreground">Pilih satu keadaan untuk melihat dampaknya ke portofolio, tujuan, dan dana daruratmu.</p>}
    </>
  );
}

export default function Scenarios() {
  const { data, error, isFetching, refetch } = useScenarioOptions();
  return (
    <div className="grid gap-8">
      <header className="grid gap-5">
        <Link href="/portfolio" className="inline-flex min-h-touch items-center gap-2 justify-self-start text-sm text-iuno-blue-soft underline-offset-4 hover:underline"><Icon name="chevron" className="size-4 rotate-180" />Portofolio</Link>
        <div className="grid gap-3">
          <h1 className="m-0 font-display text-[clamp(30px,4vw,46px)] leading-tight font-normal tracking-display">Simulasi skenario</h1>
          <p className="m-0 max-w-[650px] text-sm leading-relaxed text-muted-foreground">Coba keadaan yang buruk sebelum terjadi, dan lihat dampaknya ke portofolio dan rencanamu. Ini simulasi, bukan perkiraan, dan tidak ada datamu yang berubah.</p>
        </div>
      </header>
      {data === undefined
        ? error === null ? <ContentSkeleton shape="rows" /> : <ErrorState title="Simulasi belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />
        : <Simulation options={data} />}
    </div>
  );
}

import type { ScenarioParameters, ScenarioResult } from "@iuno/contracts";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { ErrorState } from "@/components/states/page-states";
import { describeApiError } from "@/lib/api/errors";
import { formatMoney, formatPercent, signOf } from "@/lib/format";
import { useScenario } from "@/lib/queries/scenarios";
import { cn } from "@/lib/utils";
import { ScenarioAssumptions } from "./scenario-assumptions";
import { ScenarioFinances } from "./scenario-finances";
import { ScenarioGoals } from "./scenario-goals";
import { ScenarioPortfolio } from "./scenario-portfolio";
import { describeChange } from "./scenario-values";

function summarize({ parameters, portfolio: { change, changePercent }, goals }: ScenarioResult) {
  const what = describeChange(parameters);
  if (what === null) return "Belum ada yang diubah, jadi hasilnya sama dengan keadaan sekarang.";
  const sign = signOf(change);
  const amount = formatMoney(change.replace(/^-/, ""));
  const percent = changePercent === null ? "" : ` (${formatPercent(changePercent.replace(/^-/, ""))})`;
  const lost = goals.filter(({ before, after }) => before.reachesTarget === true && after.reachesTarget === false).length;
  return `${what}: nilai portofoliomu ${sign === 0 ? "tidak berubah" : `${sign < 0 ? "turun" : "naik"} ${amount}${percent}`}${lost > 0 ? `, dan ${lost} tujuan tidak lagi tercapai tepat waktu` : ""}.`;
}

/** Pass `null` while the parameters cannot be used. */
export function ScenarioOutcome({ parameters }: { parameters: ScenarioParameters | null }) {
  const { data, error, isFetching, isPlaceholderData, refetch } = useScenario(parameters);
  const result = parameters === null ? undefined : data;
  return (
    <div className="grid min-w-0 gap-6">
      {/* Always there, so a screen reader notices every new result. */}
      <p role="status" className="m-0 max-w-[760px] text-lead leading-relaxed">{parameters === null ? "Perbaiki isian yang ditandai untuk melihat hasilnya." : result && !isPlaceholderData && summarize(result)}</p>
      {parameters !== null && error && <ErrorState title="Simulasi belum dapat dihitung" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />}
      {result === undefined
        ? parameters !== null && !error && <ContentSkeleton shape="overview" />
        : (
          <div aria-busy={isPlaceholderData} className={cn("grid items-start gap-8 transition-opacity xl:grid-cols-[minmax(0,1.65fr)_minmax(280px,.7fr)] xl:gap-6", isPlaceholderData && "opacity-60")}>
            <div className="grid min-w-0 gap-10">
              <ScenarioPortfolio portfolio={result.portfolio} />
              <ScenarioGoals goals={result.goals} />
              <ScenarioFinances result={result} />
            </div>
            <ScenarioAssumptions result={result} />
          </div>
        )}
    </div>
  );
}

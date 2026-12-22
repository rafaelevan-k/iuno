import type { GoalWarning } from "@iuno/contracts";
import { Icon } from "@/components/icons";

/** Why the allocation may not fit the goal. Shows nothing when it does. */
export function GoalWarnings({ warnings }: { warnings: GoalWarning[] }) {
  if (warnings.length === 0) return null;
  return (
    <div className="flex items-start gap-3 rounded-md border border-warning/30 bg-warning/5 px-4 py-3 text-sm leading-relaxed">
      <Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warning" />
      <ul aria-label="Yang perlu diperiksa" className="m-0 grid list-none gap-1.5 p-0">{warnings.map(({ code, assetClass, message }) => <li key={`${code}-${assetClass}`}>{message}</li>)}</ul>
    </div>
  );
}

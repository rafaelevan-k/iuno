import type { PortfolioSummary } from "@iuno/contracts";
import { Money } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { formatDate } from "@/lib/format";

/** Without the missing deposit, the cash and total value only look complete. */
export function CashIncompleteNotice({ gap, hideAmount = false, action }: { gap: PortfolioSummary["cashIncomplete"]; hideAmount?: boolean; action?: React.ReactNode }) {
  if (gap === null) return null;
  return (
    <div role="note" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning/30 bg-warning/5 px-4 py-3 text-sm leading-relaxed">
      <div className="flex min-w-0 flex-[1_1_280px] items-start gap-3">
        <Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warning" />
        <p className="m-0"><strong>Setoran kas belum lengkap.</strong> Mulai {formatDate(gap.since)}, uang keluar melebihi kas yang tercatat, jadi kas dan nilai portofolio di sini terlalu rendah. Catat setoran {hideAmount ? "yang kurang" : <>minimal <Money value={gap.missingAmount} /></>} dengan tanggal itu atau sebelumnya.</p>
      </div>
      {action}
    </div>
  );
}

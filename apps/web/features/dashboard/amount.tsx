import { Money } from "@/components/data/values";
import { useAmountsHidden } from "@/lib/hidden-amounts";

/** An amount that stays covered while the user hides amounts. */
export function Amount({ className, ...props }: React.ComponentProps<typeof Money>) {
  if (!useAmountsHidden()) return <Money className={className} {...props} />;
  return <span className={className}><span aria-hidden="true">Rp •••••</span><span className="sr-only">nominal disembunyikan</span></span>;
}

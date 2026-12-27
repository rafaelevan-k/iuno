import Link from "next/link";
import { DateTime } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { useAccountDeletion } from "@/lib/queries/privacy";
import { PRIVACY_PAGE } from "@/lib/settings-address";

/** On every page while the account is about to go, except where it can be called off. */
export function DeletionNote({ pathname, className }: { pathname: string; className?: string }) {
  const deletion = useAccountDeletion().data?.deletion;
  if (!deletion || pathname.startsWith(PRIVACY_PAGE)) return null;
  return (
    <aside aria-label="Penghapusan akun" className={className}>
      <Icon name="clock" className="size-5 shrink-0 text-warning" />
      <p className="m-0 min-w-0 flex-1 leading-normal"><strong className="font-strong">Akunmu dihapus pada <DateTime value={deletion.scheduledFor} />.</strong> <Link href={PRIVACY_PAGE} className="font-medium text-iuno-blue-soft underline underline-offset-4 [--touch-min:0]">Lihat atau batalkan</Link></p>
    </aside>
  );
}

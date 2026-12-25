import Link from "next/link";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import type { Pending } from "@/lib/offline/pending";
import { cn } from "@/lib/utils";
import { describeKind, describeObstacle, STATUS } from "./describe-pending";
import { SYNC_PAGE } from "./sync-address";

const WAITING: Record<Pending["kind"], string> = {
  create: "Ini belum terkirim ke server.",
  update: "Ada perubahan yang belum terkirim. Yang tampil di sini masih versi server.",
  delete: "Penghapusannya belum terkirim, jadi untuk sekarang masih terlihat.",
};

/** On an entry in a list. */
export function PendingBadge({ item }: { item: Pending }) {
  const { label, tone, icon } = STATUS[item.status];
  return <Badge variant={tone}><Icon name={icon} />{item.status === "waiting" ? `${describeKind(item)} belum terkirim` : label}</Badge>;
}

/** In the panel of an entry: something about it is not on the server yet. */
export function PendingNotice({ item }: { item: Pending }) {
  return (
    <p role="status" className={cn("m-0 rounded-md p-4 text-sm leading-relaxed", item.status === "waiting" ? "bg-iuno-blue/16" : "bg-warning/10")}>
      {item.status === "waiting" ? WAITING[item.kind] : describeObstacle(item)} <Link href={SYNC_PAGE} className="text-iuno-blue-soft underline underline-offset-4">Lihat perubahannya</Link>
    </p>
  );
}

/** Next to an amount that is calculated on the server. */
export function NotYetCounted({ pending, className }: { pending: readonly Pending[]; className?: string }) {
  const items = pending.filter(({ entity }) => entity === "transaction");
  if (items.length === 0) return null;
  const isWaiting = items.every(({ status }) => status === "waiting");
  return (
    <p className={cn("m-0 flex items-start gap-2 text-sm text-warning", className)}>
      <Icon name="sync" className="mt-0.5 size-4 shrink-0" />
      <span>Belum termasuk {items.length} perubahan transaksi yang belum {isWaiting ? "terkirim" : "berlaku"}. <Link href={SYNC_PAGE} className="text-foreground underline underline-offset-4">Lihat</Link></span>
    </p>
  );
}

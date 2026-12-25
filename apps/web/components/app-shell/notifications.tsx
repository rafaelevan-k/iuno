"use client";

import type { Notification } from "@iuno/contracts";
import Link from "next/link";
import { useState } from "react";
import { DateTime } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { OnlineButton } from "@/components/online-button";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { describeApiError } from "@/lib/api/errors";
import { behaviorTab } from "@/lib/behavior-address";
import { useNotifications, useReadNotifications } from "@/lib/queries/watchlist";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { cn } from "@/lib/utils";

const ITEM = "grid min-w-0 gap-1 rounded-md p-3 text-sm";

function Item({ notification, onOpen }: { notification: Notification; onOpen: () => void }) {
  const { type, title, message, instrumentId, createdAt, readAt } = notification;
  const href = type === "decision_review_due" ? behaviorTab("reviews") : instrumentId === null ? null : `/explore/${instrumentId}`;
  const content = (
    <>
      <span className="flex items-center gap-2 font-strong text-foreground">
        {title}
        {readAt === null && <><span aria-hidden="true" className="size-2 shrink-0 rounded-pill bg-iuno-blue" /><span className="sr-only">, belum dibaca</span></>}
      </span>
      <span className="leading-relaxed text-muted-foreground wrap-anywhere">{message}</span>
      <DateTime value={createdAt} className="text-xs text-muted-foreground" />
    </>
  );
  return (
    <li>
      {href === null
        ? <div className={ITEM}>{content}</div>
        : <Link href={href} onClick={onOpen} className={cn(ITEM, "hover:bg-accent focus-visible:-outline-offset-3")}>{content}</Link>}
    </li>
  );
}

export function Notifications() {
  const [open, setOpen] = useState(false);
  const { data, error, isFetching, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } = useNotifications();
  const read = useReadNotifications();
  const keyFor = useIdempotencyKey();
  const items = data?.pages.flatMap((page) => page.items);
  const newest = items?.[0];
  const unread = data?.pages[0]?.unreadCount ?? 0;
  const markRead = (input: Parameters<typeof read.mutate>[0]["input"]) => read.mutate({ input, idempotencyKey: keyFor(input) });

  function openNotification({ id, readAt }: Notification) {
    setOpen(false);
    if (readAt === null) markRead({ ids: [id] });
  }

  return (
    <Popover open={open} onOpenChange={(next) => { setOpen(next); if (next) void refetch(); }}>
      <PopoverTrigger aria-label={unread > 0 ? `Notifikasi, ${unread} belum dibaca` : "Notifikasi"}>
        <Icon name="bell" />
        {unread > 0 && <span aria-hidden="true" data-slot="unread" className="absolute top-0.5 right-0.5 grid h-5 min-w-5 place-items-center rounded-pill bg-iuno-blue-soft px-1 text-xs font-strong text-background">{unread > 9 ? "9+" : unread}</span>}
      </PopoverTrigger>
      <PopoverContent aria-label="Notifikasi" className="flex max-h-(--radix-popover-content-available-height) flex-col gap-2 p-2">
        <div className="flex min-h-touch items-center justify-between gap-3 pl-3">
          <h2 className="m-0 text-base font-strong">Notifikasi</h2>
          {unread > 0 && newest && <OnlineButton variant="ghost" disabled={read.isPending} onClick={() => markRead({ through: newest.createdAt })}>{read.isPending ? "Menandai…" : "Tandai semua dibaca"}</OnlineButton>}
        </div>
        {read.isError && <p role="alert" className="m-0 px-3 text-sm text-negative">Belum ditandai dibaca. {describeApiError(read.error)}</p>}
        <div className="min-h-0 overflow-y-auto">
          {error && <ErrorState as="h3" title={items ? "Notifikasi terbaru belum dapat dimuat" : "Notifikasi belum dapat dimuat"} description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />}
          {items === undefined ? !error && <p role="status" className="m-0 p-3 text-sm text-muted-foreground">Memuat notifikasi…</p> : items.length === 0
            ? !error && <EmptyState as="h3" icon="bell" title="Belum ada notifikasi" description="Pengingat muncul di sini, misalnya saat target harga di watchlist tercapai." />
            : <ul aria-label="Terbaru lebih dulu" className="m-0 grid list-none gap-1 p-0">{items.map((notification) => <Item key={notification.id} notification={notification} onOpen={() => openNotification(notification)} />)}</ul>}
          {hasNextPage && !error && <OnlineButton variant="ghost" className="w-full" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>{isFetchingNextPage ? "Memuat…" : "Muat yang lebih lama"}</OnlineButton>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

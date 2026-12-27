"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { PageSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { sourceOf } from "@/lib/notification-address";
import { useNotification, useReadNotifications } from "@/lib/queries/watchlist";

/** Where a notification on the device leads: marks it as read, and goes on to what it is about. */
export function OpenNotification({ id }: { id: string }) {
  const router = useRouter();
  const { data, error, isFetching, refetch } = useNotification(id);
  const { mutate: read } = useReadNotifications();
  const hasLeft = useRef(false);

  useEffect(() => {
    if (data === undefined || hasLeft.current) return;
    hasLeft.current = true;
    if (data.readAt === null) read({ input: { ids: [data.id] }, idempotencyKey: crypto.randomUUID() });
    // Going back should not lead here again.
    router.replace(sourceOf(data));
  }, [data, read, router]);

  if (data !== undefined || error === null) return <PageSkeleton shape="detail" />;
  if (error instanceof IunoApiError && error.status === 404) {
    return <EmptyState as="h1" icon="bell" title="Notifikasi ini sudah tidak ada" description="Mungkin kamu masuk dengan akun lain, atau datanya sudah dihapus." action={<Button asChild variant="secondary"><Link href="/dashboard">Buka Ringkasan</Link></Button>} />;
  }
  return <ErrorState as="h1" title="Notifikasi belum dapat dibuka" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />;
}

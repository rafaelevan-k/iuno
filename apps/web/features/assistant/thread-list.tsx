import type { AssistantThreadItem } from "@iuno/contracts";
import Link from "next/link";
import { useState } from "react";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { describeApiError } from "@/lib/api/errors";
import { formatAge } from "@/lib/format";
import { useDeleteThread, useThreads } from "@/lib/queries/assistant";
import { useSettings } from "@/lib/queries/settings";
import { cn } from "@/lib/utils";
import { conversationPage } from "./assistant-address";

const HEADING = "assistant-threads";

type ThreadListProps = { currentId: string | null; onOpen: (id: string) => void; /** The conversation that is open is gone. */ onCurrentDeleted: () => void };

/** Every conversation, the one with the latest question first. */
export function ThreadList({ currentId, onOpen, onCurrentDeleted }: ThreadListProps) {
  const { data, error, isFetching, isFetchingNextPage, isFetchNextPageError, hasNextPage, fetchNextPage, refetch } = useThreads();
  const retention = useSettings().data?.retentionDays.assistantConversations;
  const [target, setTarget] = useState<AssistantThreadItem | null>(null);
  const items = data?.pages.flatMap((page) => page.items);
  return (
    <section aria-labelledby={HEADING} className="grid min-w-0 gap-4">
      <h2 id={HEADING} tabIndex={-1} className="m-0 text-section font-strong tracking-title scroll-my-32 outline-none">Percakapan sebelumnya</h2>
      {items === undefined && error === null && <div role="status" aria-busy="true"><span className="sr-only">Memuat percakapan…</span><Skeleton className="h-32 rounded-lg" /></div>}
      {items?.length === 0 && <p className="m-0 text-sm leading-relaxed text-muted-foreground">Belum ada. Pertanyaanmu tersimpan di sini, terenkripsi.</p>}
      {items !== undefined && items.length > 0 && (
        <ul aria-labelledby={HEADING} className="-mx-3 my-0 grid list-none gap-1 p-0">
          {items.map((thread) => (
            <li key={thread.id} className={cn("flex items-center gap-1 rounded-md", thread.id === currentId ? "bg-crater shadow-lit" : "transition-colors hover:bg-card")}>
              <Link href={conversationPage(thread.id)} aria-current={thread.id === currentId ? "page" : undefined} onClick={() => onOpen(thread.id)} className="grid min-h-touch min-w-0 flex-1 content-center gap-0.5 rounded-md px-3 py-2 text-foreground">
                <span className="line-clamp-2 text-sm leading-snug wrap-anywhere">{thread.title}</span>
                <span className="text-xs text-muted-foreground">{thread.messageCount} pertanyaan, {formatAge(thread.lastAskedAt)}</span>
              </Link>
              <IconButton icon="close" label={`Hapus percakapan: ${thread.title}`} onClick={() => setTarget(thread)} />
            </li>
          ))}
        </ul>
      )}
      {error !== null && <div role="alert" className="grid justify-items-start gap-3 text-sm leading-relaxed text-negative">Percakapan belum dapat dimuat. {describeApiError(error)}<Button variant="secondary" disabled={isFetching} onClick={() => void (isFetchNextPageError ? fetchNextPage() : refetch())}>Coba lagi</Button></div>}
      {hasNextPage && error === null && <Button variant="secondary" className="justify-self-start" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>{isFetchingNextPage ? "Memuat…" : "Muat berikutnya"}</Button>}
      {retention !== undefined && <p className="m-0 border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">Percakapan terhapus sendiri {retention} hari setelah pertanyaan terakhirnya.</p>}
      {target && <DeleteConfirmation thread={target} onClose={() => setTarget(null)} onDeleted={() => { if (target.id === currentId) onCurrentDeleted(); }} />}
    </section>
  );
}

function DeleteConfirmation({ thread, onClose, onDeleted }: { thread: AssistantThreadItem; onClose: () => void; onDeleted: () => void }) {
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const { mutate, isPending, error } = useDeleteThread();
  const confirm = () => mutate({ id: thread.id, idempotencyKey }, { onSuccess: () => { onClose(); onDeleted(); toast.success("Percakapan dihapus"); } });
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !isPending) onClose(); }}>
      {/* The button that opened this is gone after a success. */}
      <DialogContent onCloseAutoFocus={(event) => { event.preventDefault(); document.getElementById(HEADING)?.focus(); }}>
        <DialogHeader>
          <DialogTitle>Hapus percakapan ini?</DialogTitle>
          <DialogDescription className="wrap-anywhere">&ldquo;{thread.title}&rdquo; dengan {thread.messageCount} pertanyaan dan semua jawabannya dihapus permanen. Ini tidak bisa dikembalikan.</DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="m-0 text-sm leading-relaxed text-negative">{describeApiError(error)}</p>}
        <DialogFooter>
          <DialogClose asChild><Button variant="ghost" disabled={isPending}>Kembali</Button></DialogClose>
          <OnlineButton variant="destructive" disabled={isPending} onClick={confirm}>{isPending ? "Menghapus…" : error ? "Coba hapus lagi" : "Ya, hapus"}</OnlineButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

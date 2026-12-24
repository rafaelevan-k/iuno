"use client";

import { AskAssistantSchema, DEFAULT_ASSISTANT_DATA, MAX_MESSAGES_PER_THREAD, PROBLEM_CODES, type AssistantDataKind, type AssistantThread } from "@iuno/contracts";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { SCENARIOS_PAGE } from "@/features/scenarios/scenario-address";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { changeAddress } from "@/lib/change-address";
import type { LegalDocument } from "@/lib/legal-documents";
import { useAiUsage } from "@/lib/queries/ai";
import { isAnswering, useAskAssistant, useAssistantOptions, useThread } from "@/lib/queries/assistant";
import { useInstrument } from "@/lib/queries/instruments";
import { useFocusAfterRender } from "@/lib/use-focus-after-render";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { AiBudget } from "./ai-budget";
import { AiObstacle } from "./ai-obstacle";
import { Suggestions } from "./answer";
import { readAssistantAddress, writeConversation } from "./assistant-address";
import { Composer, QUESTION } from "./composer";
import { ALL_KINDS } from "./data-kinds";
import { DataScope } from "./data-scope";
import { Message, questionId } from "./message";
import { ThreadList } from "./thread-list";

const STARTERS = ["Apakah porsi portofolioku sesuai dengan target?", "Apakah dana daruratku sudah cukup?", "Apa dampaknya kalau pasar saham turun 30%?", "Apa itu durasi obligasi?"];
const aboutHolding = (name: string) => [`Apakah ${name} masih cocok untuk tujuanku?`, `Bagaimana kinerja ${name} dibanding yang sejenis?`, `Apa risiko terbesar dari ${name}?`];

const isCode = (error: unknown, code: keyof typeof PROBLEM_CODES) => error instanceof IunoApiError && error.code === PROBLEM_CODES[code];

export default function Assistant({ privacyNotice }: { privacyNotice: LegalDocument }) {
  const { threadId, instrumentId } = readAssistantAddress(useSearchParams());
  const options = useAssistantOptions();
  const usage = useAiUsage().data;
  const thread = useThread(threadId);
  const focusAfterRender = useFocusAfterRender();
  const [chosen, setChosen] = useState<AssistantDataKind[]>([...DEFAULT_ASSISTANT_DATA]);
  // A consent can also be withdrawn from somewhere else.
  const kinds = chosen.filter((kind) => options.data?.dataKinds.find((option) => option.kind === kind)?.obstacle !== "no_consent");
  const toggle = (kind: AssistantDataKind, isOn: boolean) => setChosen((now) => ALL_KINDS.filter((other) => other === kind ? isOn : now.includes(other)));
  const show = (id: string | null) => changeAddress((url) => writeConversation(url, id));
  /** Within one conversation: the one before stays on the page until the address has changed. */
  const focusIn = (id: string | null, selector: string) => focusAfterRender(() => document.querySelector<HTMLElement>(`[data-conversation="${id ?? "new"}"] ${selector}`));
  const startOver = () => { show(null); focusIn(null, "textarea"); };

  if (isCode(options.error, "assistantUnavailable")) {
    return <div className="grid gap-6"><Header /><ErrorState title="Assistant belum bisa dipakai" description={describeApiError(options.error)} retrying={options.isFetching} onRetry={() => void options.refetch()} /></div>;
  }
  const latest = thread.data?.messages.at(-1);
  return (
    <div className="grid gap-6">
      <Header action={threadId !== null && <Button variant="secondary" className="md:shrink-0" onClick={startOver}><Icon name="plus" />Percakapan baru</Button>} />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,.8fr)]">
        <div className="grid min-w-0 gap-5">
          {usage && <AiObstacle usage={usage} privacyNotice={privacyNotice} onSolved={() => focusIn(threadId, "textarea")} />}
          {threadId !== null && thread.data === undefined
            ? thread.error === null
              ? <ContentSkeleton shape="rows" />
              : isCode(thread.error, "resourceNotFound")
                ? <EmptyState as="h2" icon="search" title="Percakapan tidak ditemukan" description="Percakapan ini mungkin sudah dihapus, atau masa simpannya sudah habis." action={<Button onClick={startOver}>Mulai percakapan baru</Button>} />
                : <ErrorState title="Percakapan belum dapat dimuat" description={describeApiError(thread.error)} retrying={thread.isFetching} onRetry={() => void thread.refetch()} />
            : <Conversation
                // What was typed belongs to one conversation. A new one keeps it until it has an address.
                key={threadId ?? `new ${instrumentId}`}
                thread={thread.data} instrumentId={instrumentId} kinds={kinds} onShare={(kind) => toggle(kind, true)}
                hasConnectionError={thread.error !== null} isBlocked={usage !== undefined && usage.obstacle !== null}
                estimate={options.data?.estimate} remaining={usage?.budget.remaining}
                onAsked={(receipt) => { show(receipt.threadId); focusAfterRender(() => document.getElementById(questionId(receipt.messageId))); }}
              />}
        </div>
        <aside aria-label="Data, budget, dan riwayat" className="grid min-w-0 gap-5">
          <DataScope
            options={options.data} error={options.error} retrying={options.isFetching} onRetry={() => void options.refetch()}
            kinds={kinds} onToggle={toggle} lastSent={latest?.sent ?? null}
            onWithdrawn={() => {
              // Allowing it again later is no reason to send the journal at once.
              toggle("journal", false);
              focusAfterRender(() => document.querySelector<HTMLElement>("[data-ai-obstacle]"));
            }}
          />
          {usage && <AiBudget usage={usage} estimate={options.data?.estimate} />}
          <ThreadList
            currentId={threadId} onCurrentDeleted={() => show(null)}
            onOpen={(id) => focusIn(id, "li:last-child h2")}
          />
        </aside>
      </div>
    </div>
  );
}

const Header = ({ action }: { action?: React.ReactNode }) => (
  <header className="flex flex-col items-start justify-between gap-5 md:flex-row md:items-end">
    <div className="grid gap-3">
      <h1 className="m-0 font-display text-[clamp(32px,4vw,48px)] leading-tight font-normal tracking-display">Iuno Assistant</h1>
      <p className="m-0 max-w-[620px] leading-relaxed text-muted-foreground">Tanya tentang portofolio, tujuan, dan kondisi keuanganmu. Iuno yang menghitung angkanya, AI hanya menyusun jawabannya, dan tidak ada transaksi yang dilakukan dari sini.</p>
    </div>
    {action}
  </header>
);

type ConversationProps = {
  thread: AssistantThread | undefined;
  /** From the address, for a question that starts at an instrument. */
  instrumentId: string | null;
  kinds: readonly AssistantDataKind[];
  onShare: (kind: AssistantDataKind) => void;
  hasConnectionError: boolean;
  isBlocked: boolean;
  onAsked: (receipt: { threadId: string; messageId: string }) => void;
} & Pick<React.ComponentProps<typeof Composer>, "estimate" | "remaining">;

function Conversation({ thread, instrumentId, kinds, onShare, hasConnectionError, isBlocked, onAsked, estimate, remaining }: ConversationProps) {
  const [text, setText] = useState("");
  const [isAboutForgotten, setIsAboutForgotten] = useState(false);
  const fromAddress = useInstrument(instrumentId ?? "", { enabled: instrumentId !== null });
  const ask = useAskAssistant();
  const keyFor = useIdempotencyKey();
  const messages = thread?.messages ?? [];
  const latest = messages.at(-1);
  // The next question is still about the same thing, unless the user says otherwise.
  const about = isAboutForgotten ? null : latest ? latest.instrument : fromAddress.data ?? null;
  const isOpen = latest !== undefined && isAnswering(latest);
  const isFull = messages.length >= MAX_MESSAGES_PER_THREAD;

  function send(question: string, instrument: { id: string; name: string } | null) {
    const input = AskAssistantSchema.parse({ question, dataKinds: kinds, instrumentId: instrument?.id ?? null });
    const threadId = thread?.id ?? null;
    ask.mutate({ threadId, input, instrument: instrument && { id: instrument.id, name: instrument.name }, idempotencyKey: keyFor({ threadId, input, after: latest?.id ?? null }) }, {
      onSuccess: (receipt) => { setText(""); onAsked(receipt); },
    });
  }
  const suggest = (question: string) => { setText(question); document.getElementById(QUESTION)?.focus(); };

  if (fromAddress.isLoading) return <ContentSkeleton shape="rows" />;
  return (
    <div data-conversation={thread?.id ?? "new"} className="grid min-w-0 gap-5">
      {latest === undefined
        ? (
          <section aria-labelledby="assistant-start" className="grid gap-4 rounded-xl border border-border bg-panel p-4 xs:p-5 sm:p-6">
            <h2 id="assistant-start" className="m-0 font-display text-2xl font-normal tracking-title">Mau tanya apa?</h2>
            {fromAddress.error && <p role="alert" className="m-0 text-sm leading-relaxed text-negative">Instrumen yang ingin kamu tanyakan belum dapat dimuat, jadi sebutkan namanya di pertanyaanmu. {describeApiError(fromAddress.error)}</p>}
            <Suggestions questions={about === null ? STARTERS : aboutHolding(about.name)} onSuggest={suggest} />
            <p className="m-0 text-sm leading-relaxed text-muted-foreground">Mau mencoba angkanya sendiri, tanpa AI? Buka <Link href={SCENARIOS_PAGE} className="text-iuno-blue-soft underline underline-offset-4">Simulasi skenario</Link>.</p>
          </section>
        )
        : <ol aria-label="Percakapan" className="m-0 grid list-none gap-5 p-0">
            {messages.map((message) => (
              <li key={message.id} className="min-w-0">
                <Message
                  message={message} isLatest={message === latest} kinds={kinds} againBlocked={ask.isPending || isBlocked || isFull}
                  onAskAgain={() => send(message.question, message.instrument)}
                  onShare={onShare} onSuggest={suggest}
                />
              </li>
            ))}
          </ol>}
      {isOpen && hasConnectionError && <p role="alert" className="m-0 flex items-start gap-3 text-sm leading-relaxed"><Icon name="offline" className="mt-0.5 size-4 shrink-0 text-warning" />Status terbaru belum dapat dimuat. Iuno mencoba lagi sendiri, dan jawabannya tetap disusun.</p>}
      {isFull
        ? <p className="m-0 rounded-xl border border-border bg-panel p-5 text-sm leading-relaxed">Percakapan ini sudah berisi {MAX_MESSAGES_PER_THREAD} pertanyaan. Mulai percakapan baru untuk bertanya lagi.</p>
        : <Composer
            text={text} onChange={setText} onAsk={() => send(text, about)} about={about} onForgetAbout={() => setIsAboutForgotten(true)}
            kinds={kinds} estimate={estimate} remaining={remaining} isSending={ask.isPending}
            blocked={isBlocked ? "AI belum bisa dipakai. Lihat keterangan di atas." : isOpen ? "Tunggu jawabannya selesai, atau batalkan dulu." : null}
            error={ask.error && describeApiError(ask.error)}
          />}
    </div>
  );
}

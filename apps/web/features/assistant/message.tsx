import type { AssistantMessage } from "@iuno/contracts";
import { useEffect, useRef } from "react";
import { WaitingMoon } from "@/components/data/moon";
import { DateTime } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { OnlineButton } from "@/components/online-button";
import { describeApiError } from "@/lib/api/errors";
import { isAnswering, useCancelQuestion } from "@/lib/queries/assistant";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { Answer, type AnswerActions } from "./answer";
import { SentData } from "./evidence";
import { describeFailure, describeStatus } from "./message-status";

export const questionId = (messageId: string) => `question-${messageId}`;

type MessageProps = AnswerActions & {
  message: AssistantMessage;
  isLatest: boolean;
  againBlocked: boolean;
  onAskAgain: () => void;
};

/** One question with everything that came of it. */
export function Message({ message, isLatest, againBlocked, onAskAgain, ...actions }: MessageProps) {
  const { id, question, instrument, askedAt, failure, answer, sent, status } = message;
  const isOpen = isAnswering(message);
  const heading = useRef<HTMLHeadingElement>(null);
  const cancel = useCancelQuestion();
  const keyFor = useIdempotencyKey();

  // The button that had the focus is gone once the question is over.
  const wasOpen = useRef(isOpen);
  useEffect(() => {
    if (!isOpen && wasOpen.current && document.activeElement === document.body) heading.current?.focus();
    wasOpen.current = isOpen;
  }, [isOpen]);

  const canAskAgain = isLatest && (status === "failed" || status === "cancelled" || answer?.outcome === "insufficient_data");
  return (
    <article aria-labelledby={questionId(id)} className="grid min-w-0 gap-6">
      <header className="grid gap-4">
        <div className="grid max-w-[60ch] gap-1 justify-self-end rounded-2xl rounded-br-xs bg-crater px-5 py-3.5 shadow-lit">
        <p className="m-0 text-xs text-muted-foreground">Kamu bertanya <DateTime value={askedAt} />{instrument !== null && <span className="wrap-anywhere"> tentang {instrument.name}</span>}</p>
        <h2 ref={heading} id={questionId(id)} tabIndex={-1} className="m-0 scroll-my-32 text-lg leading-relaxed font-strong whitespace-pre-line wrap-anywhere outline-none">{question}</h2>
        </div>
        {/* Always there, so a screen reader notices every change. */}
        <p role="status" className="m-0 flex items-center gap-2 text-sm text-muted-foreground">{isOpen && <WaitingMoon />}{describeStatus(message)}</p>
      </header>

      {isOpen && (
        <div className="grid justify-items-start gap-2">
          <OnlineButton variant="secondary" disabled={cancel.isPending || cancel.isSuccess} onClick={() => cancel.mutate({ messageId: id, idempotencyKey: keyFor({ cancel: id }) })}>{cancel.isPending || cancel.isSuccess ? "Membatalkan…" : "Batalkan"}</OnlineButton>
          <p className="m-0 text-xs leading-relaxed text-muted-foreground">Kamu boleh membuka halaman lain; jawabannya tersimpan di sini.</p>
          {cancel.error && <p role="alert" className="m-0 text-sm text-negative">Belum dibatalkan. {describeApiError(cancel.error)}</p>}
        </div>
      )}
      {failure !== null && <p className="m-0 flex items-start gap-3 text-sm leading-relaxed"><Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warning" />{describeFailure(failure)}</p>}
      {status === "cancelled" && <p className="m-0 text-sm leading-relaxed text-muted-foreground">{sent === null ? "Belum ada yang dikirim ke AI." : "Permintaan yang sudah terkirim ke AI tetap mengurangi budgetmu."}</p>}
      {answer !== null && <Answer answer={answer} sent={sent} isLatest={isLatest} {...actions} />}
      {canAskAgain && <OnlineButton variant="secondary" className="justify-self-start" disabled={againBlocked} onClick={onAskAgain}>Tanyakan lagi</OnlineButton>}
      {!isOpen && sent !== null && <SentData sent={sent} />}
    </article>
  );
}

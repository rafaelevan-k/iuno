import { AssistantEventSchema, type AskAssistant, type AssistantEvent, type AssistantMessage, type AssistantThread } from "@iuno/contracts";
import { skipToken, useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { askAssistant, cancelQuestion, deleteThread, getAssistantOptions, getThread, getThreadPage } from "@/lib/api/assistant";
import { nextCursor } from "@/lib/api/client";
import { followEvents } from "@/lib/api/events";
import { aiKeys } from "./ai";

const POLL_MS = 1_500;
/** While events arrive by themselves: a proxy that holds them back would go unnoticed. */
const CHECK_MS = 10_000;
const THREADS_PER_PAGE = 10;

export const assistantKeys = {
  threads: ["assistant", "threads"] as const,
  thread: (id: string) => ["assistant", "thread", id] as const,
};

export const isAnswering = ({ status }: Pick<AssistantMessage, "status">) => status === "pending" || status === "running";
const lastOf = (thread: AssistantThread | undefined) => thread?.messages.at(-1);

/** What can go along with a question now, and what one costs. */
export const useAssistantOptions = () => useQuery({ queryKey: aiKeys.assistantOptions, queryFn: getAssistantOptions, staleTime: 0 });

/** The one with the latest question first. */
export const useThreads = () =>
  useInfiniteQuery({
    queryKey: assistantKeys.threads,
    queryFn: ({ pageParam }) => getThreadPage({ cursor: pageParam, limit: THREADS_PER_PAGE }),
    initialPageParam: null as string | null,
    getNextPageParam: nextCursor,
    staleTime: 0,
  });

/** The message after this event, as long as it is not over. How it ended comes with the answer. */
function withEvent(message: AssistantMessage, event: AssistantEvent): AssistantMessage | null {
  if (event.sequence !== message.events.length + 1 || (event.type !== "stage" && event.type !== "retrying")) return null;
  return { ...message, status: event.type === "stage" ? "running" : "pending", events: [...message.events, event] };
}

/** An answer that was under way can be older than a question that was asked meanwhile, or than what an event told. */
const keepNewest = (known: unknown, answer: unknown) => {
  const [before, after] = [known, answer] as [AssistantThread | undefined, AssistantThread];
  if (before === undefined || before.messages.length < after.messages.length) return after;
  if (before.messages.length > after.messages.length) return before;
  return isAnswering(lastOf(after)!) && lastOf(before)!.events.length > lastOf(after)!.events.length ? before : after;
};

/** A conversation as it is now. Follows the question that is being answered until that is over. */
export function useThread(id: string | null) {
  const queryClient = useQueryClient();
  const [hasStream, setHasStream] = useState(true);
  const query = useQuery({
    queryKey: assistantKeys.thread(id ?? ""),
    queryFn: id === null ? skipToken : () => getThread(id),
    staleTime: 0,
    structuralSharing: keepNewest,
    refetchInterval: ({ state: { data } }) => {
      const last = lastOf(data);
      return last !== undefined && isAnswering(last) && (hasStream ? CHECK_MS : POLL_MS);
    },
    refetchIntervalInBackground: true,
  });

  const last = lastOf(query.data);
  const runningId = last !== undefined && isAnswering(last) ? last.id : null;
  useEffect(() => {
    if (id === null || runningId === null) return;
    const queryKey = assistantKeys.thread(id);
    const stop = followEvents(`/v1/assistant/messages/${runningId}/events`, AssistantEventSchema, {
      onEvent: (event) => {
        const thread = queryClient.getQueryData<AssistantThread>(queryKey);
        const message = lastOf(thread);
        // The stream starts at the first event, also when some of them are known already.
        if (thread === undefined || message?.id !== runningId || event.sequence <= message.events.length) return;
        const next = withEvent(message, event);
        if (next === null) void queryClient.invalidateQueries({ queryKey });
        else queryClient.setQueryData<AssistantThread>(queryKey, { ...thread, messages: [...thread.messages.slice(0, -1), next] });
      },
      onGiveUp: () => setHasStream(false),
    });
    return () => {
      stop();
      // It is over, so it was paid for, and the next one can be estimated from it.
      for (const queryKey of [aiKeys.usage, aiKeys.assistantOptions]) void queryClient.invalidateQueries({ queryKey });
    };
  }, [queryClient, id, runningId]);
  return query;
}

type Question = { threadId: string | null; input: AskAssistant; instrument: AssistantMessage["instrument"]; idempotencyKey: string };

/** Puts a question that was accepted into its conversation, so it shows before the API is asked again. */
function addQuestion(queryClient: QueryClient, { threadId, messageId }: { threadId: string; messageId: string }, { input, instrument }: Question) {
  const askedAt = new Date().toISOString();
  const message: AssistantMessage = { id: messageId, threadId, question: input.question, dataKinds: input.dataKinds, instrument, askedAt, completedAt: null, status: "pending", failure: null, events: [], sent: null, answer: null };
  queryClient.setQueryData<AssistantThread>(assistantKeys.thread(threadId), (thread) => {
    if (thread === undefined) return { id: threadId, title: input.question, messageCount: 1, createdAt: askedAt, lastAskedAt: askedAt, messages: [message] };
    return thread.messages.some(({ id }) => id === messageId) ? thread : { ...thread, messageCount: thread.messageCount + 1, lastAskedAt: askedAt, messages: [...thread.messages, message] };
  });
}

export function useAskAssistant() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ threadId, input, idempotencyKey }: Question) => askAssistant(threadId, input, idempotencyKey),
    onSuccess: (receipt, question) => {
      addQuestion(queryClient, receipt, question);
      void queryClient.invalidateQueries({ queryKey: assistantKeys.threads });
    },
    // Something else may have been asked in it, or it may be gone.
    onError: (_error, { threadId }) => { if (threadId !== null) void queryClient.invalidateQueries({ queryKey: assistantKeys.thread(threadId) }); },
  });
}

export function useCancelQuestion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ messageId, idempotencyKey }: { messageId: string; idempotencyKey: string }) => cancelQuestion(messageId, idempotencyKey),
    // It may have been over already; then this says how it ended.
    onSuccess: ({ threadId }) => queryClient.invalidateQueries({ queryKey: assistantKeys.thread(threadId) }),
  });
}

export function useDeleteThread() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, idempotencyKey }: { id: string; idempotencyKey: string }) => deleteThread(id, idempotencyKey),
    onSuccess: (_nothing, { id }) => {
      queryClient.removeQueries({ queryKey: assistantKeys.thread(id) });
      return queryClient.invalidateQueries({ queryKey: assistantKeys.threads });
    },
  });
}
